import { type RequestMethod, type User, type UserInternal } from '@axium/core';
import { encodeWarnings, warningsHeader } from '@axium/core/requests';
import { userProtectedFields, userPublicFields } from '@axium/core/user';
import { parseCookie, stringifySetCookie } from 'cookie';
import * as io from 'ioium';
import { NoResultError } from 'kysely';
import { encodeUTF8, pick } from 'utilium';
import * as z from 'zod';
import { audit } from './audit.js';
import { createSession, extendedSessions } from './auth.js';
import { config } from './config.js';
import type { ServerRoute } from './routes.js';

/**
 * @todo Add parsing for Node.js `IncomingMessage` -> standard `Request` and standard `Response` -> Node.js `ServerResponse`
 */

/**
 * A `Request` with some commonly used stuff pre-parsed for convenience.
 * @deprecated
 */
export interface RequestEvent<Params extends Partial<Record<string, string>> = Partial<Record<string, string>>> {
	request: Request;
	url: URL;
	params: Params;
	cookies: any;
}

export interface ResponseError extends Error {
	status: number;
	name: 'ResponseError';
	responseMessage?: string;
}

export function isResponseError(e: unknown): e is ResponseError {
	return e instanceof Error && e.name === 'ResponseError' && typeof (e as ResponseError).status === 'number';
}

export function error(status: number, message: string): never {
	const error = Object.assign(new Error(message), { status });
	error.name = 'ResponseError';
	throw error;
}

export interface Redirect {
	location: string;
	status: number;
}

export function isRedirect(e: unknown): e is Redirect {
	return typeof e === 'object' && e !== null && 'location' in e && 'status' in e;
}

/**
 * Use `Response.redirect` if you can.
 * This should only when `return`ing a `Response` is not possible.
 */
export function redirect(location: string, status: number = 302): never {
	throw { location, status };
}

export function json(data: object, init?: ResponseInit): Response {
	const response = Response.json(data, init);

	if (!response.headers.has('content-length')) {
		response.headers.set('content-length', encodeUTF8(JSON.stringify(data)).length.toString());
	}

	return response;
}

export async function parseBody<const Schema extends z.ZodType>(request: Request, schema: Schema): Promise<z.infer<Schema>> {
	const contentType = request.headers.get('content-type');
	if (!contentType || !contentType.includes('application/json')) error(415, 'Invalid content type');

	const body: unknown = await request.json().catch(e => {
		if (isResponseError(e)) throw e;
		error(415, 'Invalid JSON in request body');
	});

	try {
		return schema.parse(body);
	} catch (e: any) {
		error(400, e instanceof z.core.$ZodError ? z.prettifyError(e) : 'invalid body');
	}
}

export function parseSearch<const Schema extends z.ZodType>(request: Request, schema: Schema): z.infer<Schema> {
	const url = new URL(request.url);
	const searchParams = Object.fromEntries(
		url.searchParams.entries().map(([k, v]) => {
			try {
				return [k, JSON.parse(v)];
			} catch {
				error(400, 'Invalid query parameter: ' + k);
			}
		})
	);

	try {
		return schema.parse(searchParams);
	} catch (e: any) {
		error(400, e instanceof z.core.$ZodError ? z.prettifyError(e) : 'invalid query parameters');
	}
}

export function getToken(request: Request, sensitive: boolean = false): string | undefined {
	const header_token = request.headers.get('Authorization')?.replace('Bearer ', '');
	if (header_token) return header_token;

	if (config.debug || !config.auth.header_only) {
		return parseCookie(request.headers.get('cookie') || '')[sensitive ? 'elevated_token' : 'session_token'];
	}
}

const uaParserExtension = {
	browser: [[/(axium[- ]client)\/([\d.]+)/i], ['name', 'version']],
};

export async function getPrettyUA(request: Request, uaOverride?: string): Promise<string | null> {
	const uaString = uaOverride || request.headers.get('User-Agent') || '';

	try {
		const { UAParser } = await import('ua-parser-js');
		const ua = UAParser(uaString, uaParserExtension);
		return [
			ua.browser.name,
			ua.browser.name && /axium[- ]client/i.test(ua.browser.name) ? ua.browser.version : ua.browser.major,
			ua.os.name && 'on ' + ua.os.name,
		]
			.filter(p => p)
			.join(' ');
	} catch {
		return null;
	}
}

export interface CreateSessionOptions {
	elevated?: boolean;
	noCookie?: boolean;
	clientUA?: string;
	name?: string;
}

export async function createSessionData(
	userId: string,
	request: Request,
	{ elevated = false, noCookie, clientUA, name }: CreateSessionOptions = {}
): Promise<Response> {
	const sessionName = name || (await getPrettyUA(request, clientUA));

	const { token, expires } = await createSession(userId, sessionName, elevated);

	const response = json({ userId, token: elevated && !noCookie ? '[[redacted:elevated]]' : token }, { status: 201 });

	if (!noCookie) response.headers.set('Set-Cookie', sessionCookie(token, expires, elevated));
	return response;
}

export function sessionCookie(token: string, expires: Date, elevated: boolean): string {
	return stringifySetCookie({
		name: elevated ? 'elevated_token' : 'session_token',
		value: token,
		httpOnly: true,
		path: '/',
		expires,
		secure: config.auth.secure_cookies,
		sameSite: 'lax',
	});
}

export function stripUser(user: UserInternal, includeProtected: boolean = false): User {
	return pick(user, ...userPublicFields, ...(includeProtected ? userProtectedFields : []));
}

/**
 * Turns an error into a response error with `text`.
 */
export function withError(text: string, code: number = 500) {
	return function (e: Error | ResponseError) {
		if (e.name == 'ResponseError') throw e;
		if (e instanceof NoResultError && code == 500) error(404, text);
		if (code == 500) void audit('response_error', undefined, { stack: e.stack });
		if (code >= 500) io.error(`(in response) ${text}: ${e.stack}`);
		error(code, text + (config.debug && e.message ? `: ${e.message}` : ''));
	};
}

/** Validate and transform route parameters in place */
export function parseParams(route: ServerRoute, params: Record<string, any>): void {
	for (const [key, type] of Object.entries(route.params || {})) {
		if (!type) continue;

		try {
			params[key] = type.parse(params[key]) as any;
		} catch (e: any) {
			error(400, `Invalid parameter: ${e instanceof z.core.$ZodError ? z.prettifyError(e) : '<unknown error>'}`);
		}
	}
}

export async function handleAPIRequest(request: Request, params: Record<string, any>, route: ServerRoute): Promise<Response> {
	const method = request.method as RequestMethod;

	const warnings: string[] = [];
	if (route.api && !request.headers.get('Accept')?.includes('application/json')) {
		warnings.push('Only application/json is supported');
		request.headers.set('Accept', 'application/json');
	}

	parseParams(route, params);

	if (typeof route[method] != 'function') error(405, `Method ${method} not allowed for ${route.path}`);

	const result: void | object | Response = await route[method].call(route, request, params);
	const response = result instanceof Response ? new Response(result.body, result) : json(result);
	if (!response.headers.has('Cache-Control')) response.headers.set('Cache-Control', 'no-store');

	const extended = extendedSessions.get(request);
	if (extended && !response.headers.has('Set-Cookie') && !request.headers.has('Authorization'))
		response.headers.set('Set-Cookie', sessionCookie(extended.token, extended.expires, false));

	if (warnings.length) response.headers.set(warningsHeader, encodeWarnings(warnings));
	return response;
}

export function handleResponseError(e: Error | ResponseError | Redirect) {
	const headers = { 'Cache-Control': 'no-store' };
	if (isResponseError(e)) return json({ message: e.message }, { status: e.status, headers });
	if (isRedirect(e)) return Response.redirect(e.location, e.status);
	console.error(e);
	return json({ message: 'Internal Error' + (config.debug ? ': ' + e.message : '') }, { status: 500, headers });
}

export const noCacheHeaders = {
	'Content-Type': 'text/html; charset=utf-8',
	'Cache-Control': 'no-cache, no-store, must-revalidate',
	Pragma: 'no-cache',
	Expires: '0',
};

export function parseRequestRange(itemSize: bigint, range?: string | null): { start: number; end: number; length: number } {
	let start = 0,
		end = Number(itemSize - 1n),
		length = Number(itemSize);

	if (range) {
		const [_start, _end = end] = range
			.replace(/bytes=/, '')
			.split('-')
			.map(val => (val && Number.isSafeInteger(parseInt(val)) ? parseInt(val) : undefined));

		start = typeof _start == 'number' ? _start : Number(itemSize) - _end;
		end = typeof _start == 'number' ? _end : end;
		length = end - start + 1;
	}

	return { start, end, length };
}

export function contentDispositionFor(name: string, suffix: string = '', type: 'attachment' | 'inline' = 'attachment') {
	const fallback =
		name
			.replace(/[\r\n]/g, '')
			.replace(/[^\x20-\x7E]/g, '_')
			.trim()
			.replace(/[\\"]/g, '\\$&') || 'download';

	const encoded = encodeURIComponent(name.replace(/[\r\n]/g, '')).replace(
		/['()*]/g,
		char => '%' + char.charCodeAt(0).toString(16).toUpperCase()
	);

	return `${type}; filename="${fallback}${suffix}"; filename*=UTF-8''${encoded}${suffix}`;
}
