import type { ClientToServerEvents, ServerToClientEvents } from '@axium/core/socket';
import { ServerToClient } from '@axium/core/socket';
import * as io from 'ioium';
import type { ManagerOptions, Socket as PlainSocket, SocketOptions } from 'socket.io-client';
import { io as socketIO } from 'socket.io-client';
import type * as z from 'zod';
import { origin, token, userAgent } from './requests.js';

export interface Socket extends PlainSocket<ServerToClientEvents, ClientToServerEvents> {}

const listeners = new Set<Parameters<Socket['on']>>();

export function addListener<T extends keyof ServerToClient & string>(event: T, listener: ServerToClientEvents[T]) {
	const schema = ServerToClient[event] as z.ZodFunction<any, z.ZodVoid>;

	if (!schema) io.warn(`Attaching a listener to the '${event as string}' socket event without schema`);
	const run = (...args: unknown[]) => void (listener as (...args: unknown[]) => unknown)(...args);
	const entry: Parameters<Socket['on']> = [event, schema ? schema.implement(run) : listener];
	listeners.add(entry);
	socket?.on(...entry);
}

const connectListeners = new Set<() => void>();

/**
 * Run a listener whenever the socket connects, including reconnections.
 * @returns a function that removes the listener
 */
export function onConnect(listener: () => void): () => void {
	connectListeners.add(listener);
	return () => connectListeners.delete(listener);
}

const lostListeners = new Set<() => void>();

/**
 * Run a listener whenever the socket loses its connection or fails to connect, but not when it is closed with `disconnect`.
 * @returns a function that removes the listener
 */
export function onConnectionLost(listener: () => void): () => void {
	lostListeners.add(listener);
	return () => lostListeners.delete(listener);
}

function runListeners(listeners: Set<() => void>, name: string): void {
	for (const listener of listeners) {
		try {
			listener();
		} catch (e) {
			io.error(`Socket ${name} listener failed:`, io.errorText(e));
		}
	}
}

export interface ConnectOptions extends Partial<ManagerOptions & SocketOptions> {}

export let socket: Socket | null = null;

export function connect(opts?: ConnectOptions): Promise<Socket> {
	if (socket) return Promise.resolve(socket);

	if (!token) io.warn('Connecting to the server socket without a session token.');

	const { extraHeaders = {} } = opts || {};
	if (token) extraHeaders.Authorization = 'Bearer ' + token;
	if (userAgent) extraHeaders['User-Agent'] = userAgent;

	const current: Socket = socketIO(origin, { ...opts, extraHeaders });
	socket = current;
	for (const [event, listener] of listeners) current.on(event, listener);

	const { promise, resolve, reject } = Promise.withResolvers<Socket>();

	current.on('connect', () => {
		io.debug('socket: Connected as ' + current.id);
		resolve(current);
		runListeners(connectListeners, 'connect');
	});

	current.on('disconnect', reason => {
		if (reason != 'io client disconnect') runListeners(lostListeners, 'connection lost');
	});

	current.on('connect_error', err => {
		if (!current.active && socket == current) socket = null;
		reject(err);
		runListeners(lostListeners, 'connection lost');
	});

	return promise;
}

/** Closes the connection to the server, so the next `connect` opens a new one. */
export function disconnect(): void {
	socket?.disconnect();
	socket = null;
}
