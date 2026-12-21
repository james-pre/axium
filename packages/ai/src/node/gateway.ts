import * as llama from './llama.js';

/** The API format a gateway path uses */
export type Format = 'openai' | 'anthropic';

const anthropicErrorTypes: Record<number, string> = {
	400: 'invalid_request_error',
	401: 'authentication_error',
	403: 'permission_error',
	404: 'not_found_error',
	413: 'request_too_large',
	503: 'overloaded_error',
};

/** An error in the format the client's API uses */
export function errorResponse(format: Format, status: number, message: string): Response {
	const body =
		format == 'anthropic'
			? { type: 'error', error: { type: anthropicErrorTypes[status] ?? 'api_error', message } }
			: { error: { message, type: status < 500 ? 'invalid_request_error' : 'server_error', code: status } };
	return Response.json(body, { status });
}

/** Paths under `/v1/` that are forwarded to llama-server, by the API format they use */
export const forwarded: Record<string, Format> = {
	'chat/completions': 'openai',
	'chat/completions/input_tokens': 'openai',
	completions: 'openai',
	responses: 'openai',
	'responses/input_tokens': 'openai',
	embeddings: 'openai',
	messages: 'anthropic',
	'messages/count_tokens': 'anthropic',
};

/** Sends a request body to a path under llama-server's `/v1/`, passing its response through */
export async function forward(format: Format, path: string, body: unknown, signal?: AbortSignal): Promise<Response> {
	if (!llama.isRunning()) return errorResponse(format, 503, 'llama-server is not running');

	const upstream = await llama.send('v1/' + path, { method: 'POST', body: JSON.stringify(body), signal });

	return new Response(upstream.body, {
		status: upstream.status,
		headers: { 'Content-Type': upstream.headers.get('Content-Type') ?? 'application/json' },
	});
}
