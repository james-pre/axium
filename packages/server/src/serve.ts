import type { RequestMethod } from '@axium/core';
import { _debugOutput, debug, warn } from 'ioium/node';
import { plugins } from '@axium/core/plugins';
import '@axium/server/api/index';
import { readFileSync } from 'node:fs';
import type { Http2ServerRequest, Http2Server } from 'node:http2';
import { createServer, createSecureServer, Http2ServerResponse } from 'node:http2';
import { join } from 'node:path/posix';
import { styleText } from 'node:util';
import config from './config.js';
import { convertFromResponse, convertToRequest } from './internal_requests.js';
import { error, handleAPIRequest, handleResponseError, json, parseParams } from './requests.js';
import { resolveRoute, type MaybePromise, type ServerRoute } from './routes.js';

async function handleRequestDefault(req: Request): Promise<Response> {
	const url = new URL(req.url);
	const [route, params] = resolveRoute(url) ?? [];

	if (!route && url.pathname === '/' && config.debug_home)
		return new Response(null, { status: 303, headers: { Location: '/_axium/default' } });

	if (config.debug) console.log(styleText('blueBright', req.method.padEnd(7)), route ? route.path : url.pathname);

	if (!route) return new Response('Not Found', { status: 404 });

	if (route.server == true) {
		if (route.api) return await handleAPIRequest(req, params!, route).catch(handleResponseError);

		const run = route[req.method as RequestMethod];
		if (typeof run !== 'function') {
			error(405, `Method ${req.method} not allowed for ${route.path}`);
		}
		try {
			parseParams(route, params!);
			const result = await run(req, params!);
			if (result instanceof Response) return result;
			return json(result);
		} catch (e: any) {
			return handleResponseError(e);
		}
	}

	return json({ message: 'Not Implemented' }, { status: 501 });
}

const kNext = Symbol('next');

function __next(error?: any): never {
	throw { [kNext]: error };
}

export interface ServeOptions {
	secure: boolean;
	ssl_key: string;
	ssl_cert: string;
	build: string;
	multiBuild: boolean;
}

async function _getMultiBuildHandler(): Promise<(req: Http2ServerRequest, res: Http2ServerResponse) => void> {
	const handlers: ((req: Http2ServerRequest, res: Http2ServerResponse, next: (error?: any) => never) => void)[] = [];

	for (const plugin of plugins.values()) {
		if (!plugin.server?.http_handler) continue;

		try {
			const { handler } = await import(join(plugin.dirname, plugin.server.http_handler));
			handlers.push(handler);
			debug(`Loaded plugin handler: ${plugin.name}`);
		} catch (e: any) {
			warn(
				`Failed to load plugin HTTP handler for ${plugin.name} ${_debugOutput ? ': ' + (e instanceof Error ? e.message : e) : ''}`
			);
		}
	}

	// @ts-expect-error 7016 - it is plain JS
	const { handler: handleFrontendRequest } = await import('../build/handler.js');
	handlers.push(handleFrontendRequest);

	function handle(incoming: Http2ServerRequest, response: Http2ServerResponse) {
		incoming.headers.host ||= incoming.headers[':authority'];

		for (const handler of handlers) {
			const maybeResponse = new Http2ServerResponse(incoming.stream);
			try {
				handler(incoming, maybeResponse, __next);
			} catch (e: any) {
				if (!e || !(kNext in e)) {
					response.statusCode = 500;
					response.end('Internal Server Error');
					console.error(e);
					return;
				}

				console.debug(`next@${handler.name} (${e[kNext]})`);
			}

			if (maybeResponse.statusCode != 404) {
				for (const [name, value] of Object.entries(maybeResponse.getHeaders())) {
					if (value !== undefined) response.setHeader(name, value);
				}
			}
		}

		let req: Request;
		try {
			req = convertToRequest(incoming);
		} catch (e: any) {
			convertFromResponse(response, handleResponseError(e));
			return;
		}
		void handleRequestDefault(req).then(res => convertFromResponse(response, res));
	}

	return handle;
}

async function _runRoute(
	route: ServerRoute,
	run: (request: Request, params: Partial<Record<string, unknown>>) => MaybePromise<object | Response>,
	request: Request,
	params: Partial<Record<string, unknown>>
): Promise<Response> {
	try {
		parseParams(route, params);
		const result = await run(request, params);
		if (result instanceof Response) return result;
		try {
			return json(result);
		} catch {
			console.debug('Failed to serialize response JSON for', route.path, ':', result);
			error(500, 'Failed to serialize response JSON');
		}
	} catch (e: any) {
		return handleResponseError(e);
	}
}

async function _getLinkedBuildHandler(
	buildPath: string = '../build/handler.js'
): Promise<(req: Http2ServerRequest, res: Http2ServerResponse) => void> {
	const { handler: handleFrontendRequest } = await import(buildPath);

	return function handle(req: Http2ServerRequest, res: Http2ServerResponse) {
		const url = new URL(req.url, config.origin);
		const [route, params = {}] = resolveRoute(url) ?? [];

		if (!route && url.pathname === '/' && config.debug_home) {
			res.writeHead(303, { Location: '/_axium/default' }).end();
			return;
		}

		if (config.debug) console.log(styleText('blueBright', req.method.padEnd(7)), route ? route.path : url.pathname);

		if (route && route.server == true) {
			let request: Request;
			try {
				request = convertToRequest(req);
			} catch (e: any) {
				convertFromResponse(res, handleResponseError(e));
				return;
			}
			if (route.api) {
				void handleAPIRequest(request, params, route)
					.catch(handleResponseError)
					.then(response => convertFromResponse(res, response));
				return;
			}

			const run = route[request.method as RequestMethod]?.bind(route);
			if (typeof run !== 'function') {
				res.writeHead(405).end(`Method ${request.method} not allowed for ${route.path}`);
				return;
			}
			void _runRoute(route, run, request, params).then(response => convertFromResponse(res, response));
			return;
		}

		req.headers.host ||= req.headers[':authority'];

		handleFrontendRequest(req, res);
		return;
	};
}

export async function serve(opt: Partial<ServeOptions>): Promise<Http2Server> {
	const handle = await _getLinkedBuildHandler(opt.build);

	if (!opt.secure && !config.web.secure) return createServer(handle);

	const server = createSecureServer(
		{
			allowHTTP1: true,
			settings: {
				initialWindowSize: 1048576 * 8,
				maxFrameSize: 1048576 * 8,
			},
			key: readFileSync(opt.ssl_key || config.web.ssl_key),
			cert: readFileSync(opt.ssl_cert || config.web.ssl_cert),
		},
		handle
	);
	server.on('session', session => session.setLocalWindowSize(1048576 * 32));
	return server;
}
