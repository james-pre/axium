import type { APIParameters, Endpoint, RequestBody, Result } from '@axium/core/api';
import { $API } from '@axium/core/api';
import { errorText } from 'ioium';
import { decodeWarnings, warningsHeader, type RequestMethod } from '@axium/core/requests';
import { prettifyError } from 'zod';

// @ts-expect-error 2339
BigInt.prototype.toJSON = function (this: bigint) {
	return Number(this);
};

export let token: string | null = null;

export function setToken(value: string | null): void {
	token = value;
}

export let prefix = '/api/',
	origin = globalThis.location?.origin || 'https://localhost/';

export function setPrefix(value: string): void {
	prefix = value;
	origin = new URL(prefix, origin).origin;
}

/** Thrown when a request gets no response from the server, e.g. because it is unreachable. */
export class NetworkError extends Error {}

export function throwNetworkError(e: unknown): never {
	if (!(e instanceof TypeError)) throw e;
	const cause = e.cause as (Error & { code?: string }) | undefined;
	const reason = (cause && (errorText(cause) || cause.code)) || e.message;
	throw new NetworkError(`Could not reach ${origin}: ${reason}`, { cause: e });
}

export let userAgent: string | null = null;

/**
 * Only for use on non-browser clients, e.g. Node.js
 */
export function useUserAgent(ua: string | null) {
	userAgent = ua;
}

/** Logs the warnings the server sent about a request */
export function logWarnings(response: Response): void {
	for (const warning of decodeWarnings(response.headers.get(warningsHeader))) console.warn('[API]', warning);
}

/** Sends a request, resulting in the JSON the server responded with. */
async function requestJSON(url: string, options: RequestInit): Promise<unknown> {
	const response = await fetch(url, options).catch(throwNetworkError);

	if (!response.headers.get('Content-Type')?.includes('application/json')) {
		const message = `Unexpected response type: ${response.headers.get('Content-Type')}`;
		if (response.status == 404) throw Object.assign(new Error(message), { status: 404 });
		throw new NetworkError(`Could not reach ${origin}: ${message}`);
	}

	const json: any = await response.json().catch(() => ({ message: 'Unknown server error (invalid JSON response)' }));

	// Proxies like Cloudflare can also respond with JSON
	if (!response.ok && typeof json?.message != 'string')
		throw new NetworkError(`Could not reach ${origin}: ${json?.title ?? response.status}`);

	logWarnings(response);

	if (!response.ok) throw Object.assign(new Error(json.message), { status: response.status });
	return json;
}

/** Where responses are kept, so they are available while the server can't be reached */
export interface ResponseStorage {
	/** @returns nothing when there is no saved response */
	read(key: string): unknown;
	write(key: string, response: unknown): void;
}

let savedResponses: { storage: ResponseStorage; isSaved: (endpoint: string) => boolean } | undefined;

/**
 * Keeps responses to requests that only get data. Service workers already do this for web pages.
 * @param isSaved Whether responses from an endpoint are kept
 */
export function saveResponses(storage: ResponseStorage, isSaved: (endpoint: string) => boolean): void {
	savedResponses = { storage, isSaved };
}

/** How long to wait for the server before using a saved response, in milliseconds */
const patience = 3000;

/** How long to wait when the last request didn't reach the server, in milliseconds */
const offlinePatience = 500;

let isReachable = true;

/** Gets something from the server and keeps it, or uses what was kept last when the server can't be reached. */
export async function getSaved(key: string, get: () => Promise<unknown>): Promise<unknown> {
	if (!savedResponses) return await get();

	const { storage } = savedResponses;
	const fresh = get().then(
		response => {
			isReachable = true;
			storage.write(key, response);
			return response;
		},
		error => {
			if (error instanceof NetworkError) isReachable = false;
			throw error;
		}
	);

	const saved = storage.read(key);
	if (saved === undefined || saved === null) return await fresh;

	const { promise: late, resolve } = Promise.withResolvers<unknown>();
	const timeout = setTimeout(resolve, isReachable ? patience : offlinePatience, saved);
	try {
		return await Promise.race([fresh, late]);
	} catch (error) {
		if (error instanceof NetworkError) return saved;
		throw error;
	} finally {
		clearTimeout(timeout);
		fresh.catch(() => {});
	}
}

export async function fetchAPI<const E extends Endpoint, const M extends keyof $API[E] & RequestMethod>(
	method: M,
	endpoint: E,
	data?: RequestBody<M, E>,
	...params: APIParameters<E>
): Promise<Result<M, E>> {
	const options: RequestInit & { headers: Record<string, string> } = {
		method,
		headers: {
			'Content-Type': 'application/json',
			Accept: 'application/json',
		},
	};

	const schema = $API[endpoint]?.[method];

	if (schema && Array.isArray(schema))
		try {
			data = schema[0].parse(data);
		} catch (e: any) {
			throw prettifyError(e);
		}

	if (token) options.headers.Authorization = 'Bearer ' + token;
	if (userAgent) options.headers['User-Agent'] = userAgent;

	const parts = [];

	for (const part of endpoint.split('/')) {
		if (!part.startsWith(':')) {
			parts.push(part);
			continue;
		}
		const value = params.shift();
		if (!value) throw new Error(`Missing parameter "${part.slice(1)}"`);
		parts.push(value);
	}

	let url = prefix + parts.join('/');

	if (method !== 'GET' && method !== 'HEAD') options.body = JSON.stringify(data);

	if (method == 'GET' && typeof data == 'object' && data != null && Object.keys(data).length) {
		const search = new URLSearchParams();
		for (const [key, value] of Object.entries(data)) {
			if (value !== undefined) search.set(key, JSON.stringify(value));
		}
		url += '?' + search.toString();
	}

	const request = () => requestJSON(url, options);
	const isSaved = (method == 'GET' || method == 'OPTIONS') && savedResponses?.isSaved(endpoint);
	const json: any = isSaved ? await getSaved(`${method} ${url.slice(prefix.length)}`, request) : await request();

	if (!schema) return json;

	const Output = Array.isArray(schema) ? schema[1] : schema;

	try {
		return Output.parse(json);
	} catch (e: any) {
		throw `${method} ${endpoint}:\n${errorText(e)}`;
	}
}
