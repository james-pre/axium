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

	const response = await fetch(url, options).catch(throwNetworkError);

	if (!response.headers.get('Content-Type')?.includes('application/json')) {
		const message = `Unexpected response type: ${response.headers.get('Content-Type')}`;
		if (response.status == 404) throw Object.assign(new Error(message), { status: 404 });
		throw new NetworkError(`Could not reach ${origin}: ${message}`);
	}

	const json: any = await response.json().catch(() => ({ message: 'Unknown server error (invalid JSON response)' }));

	logWarnings(response);

	if (!response.ok) throw Object.assign(new Error(json.message), { status: response.status });

	if (!schema) return json;

	const Output = Array.isArray(schema) ? schema[1] : schema;

	try {
		return Output.parse(json);
	} catch (e: any) {
		throw `${method} ${endpoint}:\n${errorText(e)}`;
	}
}
