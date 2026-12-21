import { getSessionAndUser, type SessionAndUser } from '@axium/server/auth';
import { error, isResponseError, withError } from '@axium/server/requests';
import { addRoute } from '@axium/server/routes';
import features from '@axium/core/features';
import * as io from 'ioium';
import * as ai from '../../common.js';
import * as gateway from '../../node/gateway.js';
import { getRows, resolveRole } from '../models.js';

/** Authenticates with a session token, as OpenAI clients (`Authorization`) and Anthropic clients (`x-api-key`) send it */
async function authenticate(request: Request): Promise<SessionAndUser> {
	if (!features('ai-gateway')) error(403, 'The AI gateway is disabled');

	const token = request.headers.get('Authorization')?.replace(/^Bearer /, '') || request.headers.get('x-api-key');
	if (!token) error(401, 'Missing API key');

	const session = await getSessionAndUser(token).catch(withError('Invalid or expired API key', 401));
	if (session.user.isSuspended) error(403, 'User is suspended');

	return session;
}

async function handle(format: gateway.Format, run: () => Promise<Response>): Promise<Response> {
	try {
		return await run();
	} catch (cause) {
		if (isResponseError(cause)) return gateway.errorResponse(format, cause.status, cause.message);
		io.warn('AI: gateway request failed:', io.errorText(cause));
		return gateway.errorResponse(format, 502, io.errorText(cause));
	}
}

for (const [path, format] of Object.entries(gateway.forwarded)) {
	addRoute({
		path: '/api/ai/gateway/v1/' + path,
		async POST(request) {
			return await handle(format, async () => {
				await authenticate(request);
				const body = await request.json().catch(withError('The request body must be JSON', 400));

				const models = await getRows();
				if (!models.some(model => model.id == body?.model)) {
					const role = ai.Role.safeParse(body?.model);
					if (!role.success) {
						const available = [...models.map(model => model.id), ...ai.roles].join(', ');
						error(404, `Unknown model "${body?.model}". Available: ${available}`);
					}
					body.model = (await resolveRole(role.data)) ?? error(503, `No model is available for the ${role.data} role`);
				}

				return await gateway.forward(format, path, body, request.signal);
			});
		},
	});
}

addRoute({
	path: '/api/ai/gateway/v1/models',
	async GET(request) {
		return await handle('openai', async () => {
			await authenticate(request);

			const models = await getRows();

			/** Fields from both the OpenAI and Anthropic model list formats */
			const data = models.map(model => ({
				id: model.id,
				object: 'model',
				type: 'model',
				display_name: model.name,
				created: Math.floor(model.created.getTime() / 1000),
				created_at: model.created.toISOString(),
				owned_by: 'axium',
			}));

			return Response.json({
				object: 'list',
				data,
				has_more: false,
				first_id: data[0]?.id ?? null,
				last_id: data.at(-1)?.id ?? null,
			});
		});
	},
});
