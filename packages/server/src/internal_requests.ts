import type { Http2ServerRequest, Http2ServerResponse } from 'node:http2';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import { config } from './config.js';
import type { ResponseError } from './requests.js';

/* Credit to the SvelteKit team: https://github.com/sveltejs/kit/blob/8d1ba04825a540324bc003e85f36559a594aadc2/packages/kit/src/exports/node/index.js */
function get_raw_body(req: Http2ServerRequest): ReadableStream | null {
	if (req.method == 'GET' || req.method == 'HEAD') return null;

	const content_length = Number(req.headers['content-length']);

	// check if no request body
	if ((req.httpVersionMajor === 1 && isNaN(content_length) && req.headers['transfer-encoding'] == null) || content_length === 0) {
		return null;
	}

	let length = content_length;

	const tooLarge: ResponseError = Object.assign(new Error('Request body is too large'), { name: 'ResponseError' as const, status: 413 });
	if (config.request_size_limit) {
		const limit = Number(config.request_size_limit.bytes);
		if (!length) length = limit;
		else if (length > limit) throw tooLarge;
	}

	if (req.destroyed) {
		const readable = new ReadableStream();
		void readable.cancel();
		return readable;
	}

	let size = 0;
	let cancelled = false;

	return new ReadableStream({
		start(controller) {
			req.on('error', error => {
				cancelled = true;
				controller.error(error);
			});

			req.on('end', () => {
				if (cancelled) return;
				controller.close();
			});

			req.on('data', chunk => {
				if (cancelled) return;

				size += chunk.length;
				if (size > length) {
					cancelled = true;
					controller.error(tooLarge);
					return;
				}

				controller.enqueue(chunk);

				if (controller.desiredSize === null || controller.desiredSize <= 0) {
					req.pause();
				}
			});
		},

		pull() {
			req.resume();
		},

		cancel(reason) {
			cancelled = true;
			req.destroy(reason);
		},
	});
}

/** @throws {ResponseError} if the request body is larger than allowed */
export function convertToRequest(req: Http2ServerRequest): Request {
	const headers = new Headers();
	for (const [key, value] of Object.entries(req.headers)) {
		if (value === undefined || key[0] == ':') continue;
		if (!Array.isArray(value)) headers.append(key, String(value));
		else for (const v of value) headers.append(key, String(v));
	}

	/** @see https://github.com/nodejs/node/issues/42529 */
	const request = new Request(config.origin + req.url, {
		// @ts-expect-error 2353
		duplex: 'half',
		method: req.method,
		headers,
		body: get_raw_body(req),
	});
	return request;
}

export function convertFromResponse(res: Http2ServerResponse, response: Response): void {
	res.writeHead(response.status, Object.fromEntries(response.headers));

	if (!response.body) {
		res.end();
		return;
	}

	if (response.body.locked) {
		res.write(
			'Fatal error: Response body is locked. ' +
				`This can happen when the response was already read (for example through 'response.json()' or 'response.text()').`
		);
		res.end();
		return;
	}

	if (res.destroyed) return;

	pipeline(Readable.fromWeb(response.body as NodeReadableStream), res, () => {});
}
