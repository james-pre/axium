import type { AsyncResult, Result } from '@axium/core/api';
import { PushRegistrationInit, PushSubscriptionInit } from '@axium/core/notifications';
import * as z from 'zod';
import { requireSession } from '../auth.js';
import { database } from '../db/index.js';
import { publicKey } from '../notifications.js';
import * as relay from '../relay.js';
import { error, parseBody, withError } from '../requests.js';
import { addRoute } from '../routes.js';

addRoute({
	path: '/api/push',
	GET(): Result<'GET', 'push'> {
		return { publicKey: publicKey() };
	},
});

addRoute({
	path: '/api/session/push',
	async PUT(request): AsyncResult<'PUT', 'session/push'> {
		const { endpoint, keys } = await parseBody(request, PushSubscriptionInit);
		const { id: sessionId, userId } = await requireSession(request);

		await database
			.insertInto('push_subscriptions')
			.values({ endpoint, ...keys, userId, sessionId })
			.onConflict(oc => oc.column('endpoint').doUpdateSet({ ...keys, userId, sessionId }))
			.execute()
			.catch(withError('Could not save push subscription'));

		return {};
	},
	async DELETE(request): AsyncResult<'DELETE', 'session/push'> {
		const { endpoint } = await parseBody(request, PushSubscriptionInit.pick({ endpoint: true }));
		const { userId } = await requireSession(request);

		await database
			.deleteFrom('push_subscriptions')
			.where('endpoint', '=', endpoint)
			.where('userId', '=', userId)
			.execute()
			.catch(withError('Could not remove push subscription'));

		return {};
	},
});

addRoute({
	path: '/api/session/push/registrations',
	async GET(request): AsyncResult<'GET', 'session/push/registrations'> {
		const { id: sessionId } = await requireSession(request);

		const registrations = await database
			.selectFrom('push_registrations')
			.selectAll()
			.where('sessionId', '=', sessionId)
			.orderBy('createdAt')
			.execute()
			.catch(withError('Could not get push registrations'));

		return registrations.map(relay.parseRegistration);
	},
	async PUT(request): AsyncResult<'PUT', 'session/push/registrations'> {
		const { application } = await parseBody(request, PushRegistrationInit);
		const { id: sessionId } = await requireSession(request);

		const registration = await database
			.insertInto('push_registrations')
			.values({ id: relay.createRegistrationId(), sessionId, application })
			.returningAll()
			.executeTakeFirstOrThrow()
			.catch(withError('Could not create push registration'));

		return relay.parseRegistration(registration);
	},
});

addRoute({
	path: '/api/session/push/registrations/:id',
	params: { id: z.string().regex(relay.registrationIdPattern) },
	async DELETE(request, { id }): AsyncResult<'DELETE', 'session/push/registrations/:id'> {
		const { id: sessionId } = await requireSession(request);

		const registration = await database
			.deleteFrom('push_registrations')
			.where('id', '=', id)
			.where('sessionId', '=', sessionId)
			.returningAll()
			.executeTakeFirst()
			.catch(withError('Could not remove push registration'));

		if (!registration) error(404, 'Push registration not found');

		return relay.parseRegistration(registration);
	},
});

addRoute({
	path: '/api/session/push/messages',
	async DELETE(request): AsyncResult<'DELETE', 'session/push/messages'> {
		const { ids } = await parseBody(request, z.object({ ids: z.uuid().array().max(1000) }));
		const { id: sessionId } = await requireSession(request);

		await relay.acknowledge(sessionId, ids).catch(withError('Could not acknowledge push messages'));

		return {};
	},
});

addRoute({
	path: '/raw/push',
	async GET(request) {
		const { id: sessionId } = await requireSession(request);

		return new Response(await relay.stream(sessionId), {
			headers: { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' },
		});
	},
});

const topicPattern = /^[\w-]{1,32}$/;

addRoute({
	path: '/raw/push/:id',
	params: { id: z.string().regex(relay.registrationIdPattern) },
	async POST(request, { id }) {
		if (Number(request.headers.get('Content-Length')) > relay.maxMessageSize) return new Response(null, { status: 413 });

		const ttl = Number(request.headers.get('TTL') ?? Infinity);
		if (!(ttl >= 0)) return new Response('Invalid TTL', { status: 400 });

		const topic = request.headers.get('Topic');
		if (topic !== null && !topicPattern.test(topic)) return new Response('Invalid topic', { status: 400 });

		const data = new Uint8Array(await request.arrayBuffer());
		if (data.length > relay.maxMessageSize) return new Response(null, { status: 413 });

		const message = await relay.deliver(id, data, { ttl, topic });
		if (!message) return new Response(null, { status: 404 });

		const stored = Math.round((message.expires.getTime() - Date.now()) / 1000);
		return new Response(null, { status: 201, headers: { TTL: Math.max(stored, 0).toString() } });
	},
});
