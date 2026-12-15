import type { PushMessage, PushRegistration } from '@axium/core/notifications';
import * as io from 'ioium/node';
import { sql, type Selectable } from 'kysely';
import { randomBytes } from 'node:crypto';
import { encodeUTF8 } from 'utilium';
import config from './config.js';
import { listen } from './db/connection.js';
import { database, type Schema } from './db/index.js';

const channel = 'axium_push';

/** Push services only have to accept message bodies up to this size, in bytes */
export const maxMessageSize = 4096;

export function endpoint(registrationId: string): string {
	return new URL(`/raw/push/${registrationId}`, config.origin).href;
}

/** Registration IDs are 20 random bytes, base64url encoded */
export const registrationIdPattern = /^[\w-]{27}$/;

export function createRegistrationId(): string {
	return randomBytes(20).toBase64({ alphabet: 'base64url', omitPadding: true });
}

/** The registration an endpoint belongs to, if this server relays it */
export function registrationOf(endpoint: string): string | undefined {
	const url = URL.parse(endpoint);
	if (url?.origin != new URL(config.origin).origin) return;
	const [, raw, push, id, ...rest] = url.pathname.split('/');
	if (raw != 'raw' || push != 'push' || rest.length || !registrationIdPattern.test(id ?? '')) return;
	return id;
}

export function parseRegistration(registration: Selectable<Schema['push_registrations']>): PushRegistration {
	return { ...registration, endpoint: endpoint(registration.id) };
}

export interface DeliverOptions {
	/** How long to keep the message if it can not be delivered, in seconds */
	ttl: number;
	/** Undelivered messages with the same topic replace each other */
	topic?: string | null;
}

/**
 * Store a message for a registration and send it to any open stream of the registration's session.
 * @returns The stored message, or `undefined` if the registration does not exist.
 */
export async function deliver(
	registrationId: string,
	data: Uint8Array<ArrayBuffer>,
	{ ttl, topic = null }: DeliverOptions
): Promise<Selectable<Schema['push_messages']> | undefined> {
	const registration = await database
		.selectFrom('push_registrations')
		.select('sessionId')
		.where('id', '=', registrationId)
		.executeTakeFirst();

	if (!registration) return;

	const expires = new Date(Date.now() + Math.min(ttl, config.push.max_ttl.total('seconds')) * 1000);

	const message = await database
		.insertInto('push_messages')
		.values({ registrationId, data, topic, expires })
		.$if(!!topic, query =>
			query.onConflict(conflict =>
				conflict
					.columns(['registrationId', 'topic'])
					.doUpdateSet({ id: sql`gen_random_uuid()`, data, expires, createdAt: sql`now()` })
			)
		)
		.returningAll()
		.executeTakeFirstOrThrow();

	await sql`SELECT pg_notify(${channel}, ${registration.sessionId + ' ' + message.id})`.execute(database);

	return message;
}

function serialize(message: Pick<Selectable<Schema['push_messages']>, 'id' | 'registrationId' | 'data'>): PushMessage {
	return {
		id: message.id,
		registrationId: message.registrationId,
		data: message.data.toBase64({ alphabet: 'base64url', omitPadding: true }),
	};
}

function line(value: object): Uint8Array {
	return encodeUTF8(JSON.stringify(value) + '\n');
}

const keepaliveLine = encodeUTF8('\n');

/** An open relay stream for a session */
class Connection {
	protected closed = false;
	protected timer?: NodeJS.Timeout;

	public constructor(
		public readonly sessionId: string,
		protected controller: ReadableStreamDefaultController<Uint8Array>
	) {
		const keepalive = config.push.keepalive.total('milliseconds');
		this.send(line({ keepalive: keepalive / 1000 }));
		this.timer = setInterval(() => this.send(keepaliveLine), keepalive);

		const connections = streams.get(sessionId) ?? new Set();
		connections.add(this);
		streams.set(sessionId, connections);
	}

	public send(data: Uint8Array): void {
		if (this.closed) return;
		try {
			this.controller.enqueue(data);
		} catch {
			this.close();
		}
	}

	public close(): void {
		if (this.closed) return;
		this.closed = true;
		clearInterval(this.timer);
		const connections = streams.get(this.sessionId);
		connections?.delete(this);
		if (!connections?.size) streams.delete(this.sessionId);
	}

	/** Sends the messages that were stored while the session was not connected. */
	public async sendPending(): Promise<void> {
		const pending = await database
			.selectFrom('push_messages')
			.innerJoin('push_registrations', 'push_registrations.id', 'push_messages.registrationId')
			.select(['push_messages.id', 'push_messages.registrationId', 'push_messages.data'])
			.where('push_registrations.sessionId', '=', this.sessionId)
			.where('push_messages.expires', '>', new Date())
			.orderBy('push_messages.createdAt')
			.execute();

		for (const message of pending) this.send(line(serialize(message)));
	}
}

const streams = new Map<string, Set<Connection>>();

async function relayNotification(payload: string): Promise<void> {
	const [sessionId, messageId] = payload.split(' ');

	if (!streams.get(sessionId)?.size) return;

	const message = await database
		.selectFrom('push_messages')
		.select(['id', 'registrationId', 'data'])
		.where('id', '=', messageId)
		.executeTakeFirst();

	if (!message) return;

	for (const connection of streams.get(sessionId) ?? []) connection.send(line(serialize(message)));
}

let listening: Promise<void> | undefined;

/**
 * A newline-delimited JSON stream of the session's messages.
 * The first line has the keepalive interval in seconds; empty lines are keepalives.
 * Messages can be sent more than once until they are acknowledged.
 */
export async function stream(sessionId: string): Promise<ReadableStream<Uint8Array>> {
	listening ??= listen(channel, payload => {
		relayNotification(payload).catch(e => io.warn('Could not relay push message:', io.errorText(e)));
	}).catch(e => {
		listening = undefined;
		throw e;
	});
	await listening;

	let connection: Connection;

	return new ReadableStream<Uint8Array>({
		start(controller) {
			connection = new Connection(sessionId, controller);
			connection.sendPending().catch(e => {
				io.warn('Could not send pending push messages:', io.errorText(e));
				controller.error(e);
				connection.close();
			});
		},
		cancel() {
			connection.close();
		},
	});
}

/** Delete delivered messages */
export async function acknowledge(sessionId: string, ids: string[]): Promise<void> {
	if (!ids.length) return;

	await database
		.deleteFrom('push_messages')
		.where('id', 'in', ids)
		.where('registrationId', 'in', eb => eb.selectFrom('push_registrations').select('id').where('sessionId', '=', sessionId))
		.execute();
}
