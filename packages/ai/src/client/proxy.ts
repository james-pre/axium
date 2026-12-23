import { config as clientConfig } from '@axium/client/cli/config';
import { userAgent } from '@axium/client/requests';
import * as io from 'ioium/node';
import { timingSafeEqual } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingHttpHeaders, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';
import { decodeUTF8, encodeUTF8 } from 'utilium';
import * as ai from '../common.js';
import * as gateway from '../node/gateway.js';
import * as llama from '../node/llama.js';
import * as catalog from './catalog.js';
import { config } from './config.js';

const anthropicOrigin = 'https://api.anthropic.com';

/** The model ID for background tasks that use the model of the conversation they belong to */
export const conversationModel = 'axium:conversation';

/** The header with the proxy's key, which clients send with every request */
export const keyHeader = 'X-Axium-Proxy-Key';

/** The file holding {@link keyHeader} and the key as JSON, which only the user can read */
export function keyPath(): string {
	return join(config.data_dir, 'proxy-key.json');
}

/** The proxy's key, created the first time it's needed */
export function key(): string {
	const path = keyPath();
	if (existsSync(path)) {
		const saved: unknown = JSON.parse(readFileSync(path, 'utf8'))?.[keyHeader];
		if (typeof saved == 'string' && saved) return saved;
	}

	const created = crypto.getRandomValues(new Uint8Array(32)).toHex();
	mkdirSync(config.data_dir, { recursive: true });
	writeFileSync(path, JSON.stringify({ [keyHeader]: created }) + '\n', { mode: 0o600 });
	return created;
}

function sameKey(given: string, expected: string): boolean {
	const [a, b] = [encodeUTF8(given), encodeUTF8(expected)];
	return a.length == b.length && timingSafeEqual(a, b);
}

/** The model each Claude Code session's main conversation last used, least recently used first */
const sessionModels = new Map<string, string>();
const maxSessions = 200;

function remember(session: string, model: string): void {
	sessionModels.delete(session);
	sessionModels.set(session, model);
	if (sessionModels.size > maxSessions) sessionModels.delete(sessionModels.keys().next().value!);
}

export interface Target {
	to: 'device' | 'server' | 'anthropic';
	model: string;
}

/**
 * Where a model is served: the device's models and roles come first, then the server's.
 * Unknown models go to the server, except Claude models.
 */
export function route(model: string, session?: string): Target {
	if (model == conversationModel) return route((session && sessionModels.get(session)) || 'assistant');

	const { device, deviceRoles, server } = catalog.get();
	const deviceRunning = llama.isRunning();

	if (deviceRunning && device.some(entry => entry.id == model && ai.isUsable(entry))) return { to: 'device', model };

	const role = ai.Role.safeParse(model);
	if (role.success) {
		const onDevice = deviceRunning && ai.firstServable(device, deviceRoles[role.data], role.data);
		return onDevice ? { to: 'device', model: onDevice.id } : { to: 'server', model };
	}

	if (server?.models.some(entry => entry.id == model)) return { to: 'server', model };
	return { to: /^claude-/i.test(model) ? 'anthropic' : 'server', model };
}

/** Why the proxy refuses a request, if it does */
function rejection(request: IncomingMessage, port: number, expected: string): string | undefined {
	const { host, origin } = request.headers;
	if (host != `127.0.0.1:${port}` && host != `localhost:${port}`) return 'Unexpected Host header';
	if (origin !== undefined) return 'Requests from web pages are not accepted';

	const given = request.headers[keyHeader.toLowerCase()];
	if (typeof given != 'string' || !sameKey(given, expected)) {
		return 'Missing or wrong proxy key';
	}
}

const maxBody = 256 * 1024 * 1024;

/** @returns nothing when the body is larger than {@link maxBody} */
async function readBody(request: IncomingMessage): Promise<Uint8Array<ArrayBuffer> | undefined> {
	const chunks: Buffer[] = [];
	let size = 0;
	for await (const chunk of request as AsyncIterable<Buffer>) {
		size += chunk.length;
		if (size > maxBody) return;
		chunks.push(chunk);
	}
	return Buffer.concat(chunks);
}

const unforwardedRequestHeaders = new Set([
	'host',
	'connection',
	'keep-alive',
	'proxy-authorization',
	'te',
	'trailer',
	'transfer-encoding',
	'upgrade',
	'content-length',
	'accept-encoding',
	keyHeader.toLowerCase(),
]);

/** The request's headers for Anthropic, without ones that hold the device's Axium token */
function anthropicHeaders(incoming: IncomingHttpHeaders): Headers {
	const headers = new Headers();
	for (const [name, value] of Object.entries(incoming)) {
		if (value === undefined || unforwardedRequestHeaders.has(name)) continue;
		for (const item of [value].flat()) headers.append(name, item);
	}

	const { token } = clientConfig;
	if (token && headers.get('authorization') == 'Bearer ' + token) headers.delete('authorization');
	if (token && headers.get('x-api-key') == token) headers.delete('x-api-key');
	return headers;
}

async function toAnthropic(request: IncomingMessage, url: URL, body: Uint8Array<ArrayBuffer>, signal: AbortSignal): Promise<Response> {
	return await fetch(new URL(url.pathname + url.search, anthropicOrigin), {
		method: request.method,
		headers: anthropicHeaders(request.headers),
		body: body.length ? body : undefined,
		signal,
		redirect: 'manual',
	});
}

async function toServer(
	format: gateway.Format,
	path: string,
	body: object,
	request: IncomingMessage,
	signal: AbortSignal
): Promise<Response> {
	if (!clientConfig.server || !clientConfig.token) {
		return gateway.errorResponse(format, 401, 'This device isn’t logged in to an Axium server. Run `axc login`.');
	}

	const headers: Record<string, string> = {
		'Content-Type': 'application/json',
		Accept: request.headers.accept ?? 'application/json',
		Authorization: 'Bearer ' + clientConfig.token,
	};
	if (userAgent) headers['User-Agent'] = userAgent;

	return await fetch(new URL('/api/ai/gateway/v1/' + path, clientConfig.server), {
		method: 'POST',
		headers,
		body: JSON.stringify(body),
		signal,
		redirect: 'manual',
	});
}

/** The request body for another Claude model, without a `thinking` setting that turns thinking off */
function retarget(body: Record<string, unknown>, model: string): Uint8Array<ArrayBuffer> {
	const { thinking, ...rest } = body;
	const disabled = (thinking as { type?: unknown } | undefined)?.type == 'disabled';
	return encodeUTF8(JSON.stringify({ ...rest, model, ...(thinking === undefined || disabled ? {} : { thinking }) }));
}

function parseJSON(body: Uint8Array): Record<string, unknown> | undefined {
	try {
		const value: unknown = JSON.parse(decodeUTF8(body));
		return value && typeof value == 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
	} catch {
		return;
	}
}

async function respond(request: IncomingMessage, port: number, expected: string, signal: AbortSignal): Promise<Response> {
	const url = new URL(request.url ?? '/', 'http://127.0.0.1');
	const path = url.pathname.startsWith('/v1/') ? url.pathname.slice(4) : undefined;
	const format = (path && gateway.forwarded[path]) || 'anthropic';

	const rejected = rejection(request, port, expected);
	if (rejected) return gateway.errorResponse(format, 401, rejected);

	if (url.pathname == '/axium/status') return Response.json({ device: llama.isRunning() });

	const body = await readBody(request);
	if (!body) return gateway.errorResponse(format, 413, 'The request body is too large');

	const json = request.method == 'POST' && body.length ? parseJSON(body) : undefined;
	const model = typeof json?.model == 'string' ? json.model : undefined;
	if (!json || !model || !path) return await toAnthropic(request, url, body, signal);

	const session = request.headers['x-claude-code-session-id'];
	const fromAgent = request.headers['x-claude-code-agent-id'] !== undefined;
	if (typeof session == 'string' && !fromAgent && model != conversationModel) remember(session, model);

	const target = route(model, typeof session == 'string' ? session : undefined);
	if (target.to == 'anthropic') {
		return await toAnthropic(request, url, target.model == model ? body : retarget(json, target.model), signal);
	}

	if (!(path in gateway.forwarded)) return gateway.errorResponse(format, 404, `${url.pathname} isn’t available for self-hosted models`);

	json.model = target.model;
	if (target.to == 'device') return await gateway.forward(format, path, json, signal);
	return await toServer(format, path, json, request, signal);
}

const unforwardedResponseHeaders = new Set(['connection', 'keep-alive', 'transfer-encoding', 'content-encoding', 'content-length']);

async function send(response: ServerResponse, result: Response): Promise<void> {
	const headers: Record<string, string> = {};
	result.headers.forEach((value, name) => {
		if (!unforwardedResponseHeaders.has(name)) headers[name] = value;
	});
	response.writeHead(result.status, headers);

	if (!result.body) return void response.end();
	await pipeline(Readable.fromWeb(result.body as ReadableStream<Uint8Array>), response);
}

async function serve(request: IncomingMessage, response: ServerResponse, port: number, expected: string): Promise<void> {
	const controller = new AbortController();
	response.once('close', () => {
		if (!response.writableFinished) controller.abort();
	});

	try {
		await send(response, await respond(request, port, expected, controller.signal));
	} catch (error) {
		if (controller.signal.aborted) return;
		io.warn('AI: proxy request failed:', io.errorText(error));
		if (response.headersSent) return void response.destroy();
		await send(response, gateway.errorResponse('anthropic', 502, io.errorText(error))).catch(() => response.destroy());
	}
}

let server: Server | undefined;
let listening: number | undefined;

/** Whether a harness is set up to use the proxy */
export function isWanted(): boolean {
	return config.claude.enabled;
}

/** Runs the proxy on the configured port, moving it when the port changed */
export async function start(): Promise<void> {
	const { port } = config.proxy;
	if (server && listening == port) return;
	await stop();

	const expected = key();
	const created = createServer((request, response) => void serve(request, response, port, expected));

	created.listen(port, '127.0.0.1');
	await once(created, 'listening');

	server = created;
	listening = port;
	io.debug(`AI: proxy listening on 127.0.0.1:${port}`);
}

export async function stop(): Promise<void> {
	if (!server) return;
	const stopping = server;
	server = undefined;
	listening = undefined;

	const closed = once(stopping, 'close');
	stopping.close();
	stopping.closeAllConnections();
	await closed;
}

/** How long the proxy may take to report its status */
const statusTimeout = Temporal.Duration.from({ seconds: 2 });

/** Whether a proxy answers on the configured port with this device's key */
export async function isRunning(): Promise<boolean> {
	try {
		const response = await fetch(`http://127.0.0.1:${config.proxy.port}/axium/status`, {
			headers: { [keyHeader]: key() },
			signal: AbortSignal.timeout(statusTimeout.total('milliseconds')),
		});
		return response.ok;
	} catch {
		return false;
	}
}
