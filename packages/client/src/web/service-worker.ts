import { version } from '$app/env';
import { assets, immutable } from '$app/manifest';
import { asset, resolve } from '$app/paths';
import type { PushNotification } from '@axium/core/notifications';
import ByteSize from '@james-pre/byte-size';
import * as offlineFiles from './offlineFiles.js';
import type { PageMessage } from './pwa.js';

/// <reference no-default-lib="true"/>
/// <reference lib="webworker" />

// eslint-disable-next-line no-shadow-restricted-names
declare const globalThis: ServiceWorkerGlobalScope;

const cacheName = 'axium@' + version;

/** API responses, for using the site offline */
const savedName = 'axium-saved';

/** Images and subtitles from the server */
const savedFilesName = 'axium-saved-files';

/** How many responses each of these keeps */
const maxSaved = 5000;

/** The largest file that is saved without the user asking for it */
const maxFileSize = ByteSize.from('3 MB');

/** How long to wait for the server before using a saved response, in milliseconds */
const patience = 4000;

const versionFile = resolve('_app/version.json'),
	shell = resolve('_axium/shell');

const build = immutable.map(({ path }) => resolve(path));

const precache = new Set([...build, ...assets.map(({ path }) => asset(path)), shell]);

async function install(): Promise<void> {
	let error = null;
	try {
		const cache = await caches.open(cacheName);
		await Promise.all(Array.from(precache).map(url => cache.add(new Request(url, build.includes(url) ? {} : { cache: 'no-cache' }))));
	} catch (e: any) {
		error = e instanceof Error ? e.message : String(e);
		await caches.delete(cacheName);
		throw e;
	} finally {
		const clients = await globalThis.clients.matchAll({ includeUncontrolled: true, type: 'window' });
		for (const client of clients) client.postMessage({ type: 'install', version, error });
	}
}

globalThis.addEventListener('install', event => event.waitUntil(install()));

async function activate(): Promise<void> {
	await Promise.all((await caches.keys()).filter(key => key.startsWith('axium@') && key !== cacheName).map(key => caches.delete(key)));
	await globalThis.clients.claim();
	const clients = await globalThis.clients.matchAll({ includeUncontrolled: true, type: 'window' });
	for (const client of clients) client.postMessage({ type: 'update', version });
}

globalThis.addEventListener('activate', event => event.waitUntil(activate()));

async function maybeCached(request: Request): Promise<Response> {
	const { pathname } = new URL(request.url);

	const cache = await caches.open(cacheName);

	const hit = await cache.match(pathname);
	if (hit) return hit;

	const response = await fetch(request);
	if (response.ok && response.status != 206) await cache.put(pathname, response.clone());
	return response;
}

const session = resolve('api/session'),
	api = resolve('api/'),
	raw = resolve('raw/');

/** Responses that are only right at the time, or that are kept in another way */
const neverSaved = ['sync', 'admin', 'push'].map(name => api + name);

/** Whether the last response to a request is used when the server can't be reached */
function isSaved({ method }: Request, pathname: string): boolean {
	if (pathname == session) return method == 'POST' || method == 'GET';
	// Signing in needs new options every time
	if (method == 'OPTIONS' ? /\/(auth|passkeys)$/.test(pathname) : method != 'GET') return false;
	if (pathname.startsWith(resolve('locales/'))) return true;
	return pathname.startsWith(api) && !neverSaved.some(path => pathname.startsWith(path));
}

/** Fetches from the server, failing when a proxy answers because it can't reach the server */
async function fetchFromServer(request: Request): Promise<Response> {
	const response = await fetch(request);
	if (response.status <= 500) return response;
	const body = await response
		.clone()
		.json()
		.catch(() => null);
	if (typeof body?.message != 'string') throw new Error('The server is unreachable: ' + response.status);
	return response;
}

/** Saves a response, in place of the ones saved the longest ago when there are too many. */
async function save(cache: Cache, key: string, response: Response): Promise<void> {
	await cache.put(key, response);
	const keys = await cache.keys();
	const excess = keys.length - maxSaved;
	if (excess > 0) await Promise.all(keys.slice(0, excess).map(key => cache.delete(key)));
}

async function forgetSaved(): Promise<void> {
	await Promise.all([savedName, savedFilesName].map(name => caches.delete(name)));
}

/** @param canSave Whether a response is one to save */
async function freshOrSaved(
	event: FetchEvent,
	url: URL,
	name: string,
	canSave: (response: Response) => boolean = () => true
): Promise<Response> {
	const { request } = event;
	const cache = await caches.open(name);
	// A session is requested in different ways that all get the same response
	const isOptions = request.method == 'OPTIONS';
	const key = url.pathname == session ? url.pathname : url.pathname + (isOptions ? '?method=OPTIONS' : url.search);

	const fresh = fetchFromServer(request).then(response => {
		if (response.ok && response.status != 206 && canSave(response)) event.waitUntil(save(cache, key, response.clone()));
		else if (url.pathname == session && response.status == 401) event.waitUntil(forgetSaved());
		return response;
	});
	event.waitUntil(fresh.catch(() => {}));

	const saved = await cache.match(key, { ignoreVary: true });
	if (!saved) return await fresh;

	const { promise: late, resolve: useSaved } = Promise.withResolvers<Response>();
	const timeout = setTimeout(useSaved, patience, saved);
	return await Promise.race([fresh.catch(() => saved), late]).finally(() => clearTimeout(timeout));
}

function isSmallFile({ headers }: Response): boolean {
	const type = headers.get('Content-Type') ?? '';
	return (type.startsWith('image/') || type.startsWith('text/vtt')) && Number(headers.get('Content-Length') ?? 0) <= maxFileSize.bytes;
}

async function getFile(event: FetchEvent, url: URL): Promise<Response> {
	const { request } = event;
	const kept = url.search ? null : await offlineFiles.response(request).catch(() => null);
	if (kept) return kept;
	if (request.headers.has('Range') || ['video', 'audio', 'document'].includes(request.destination)) return await fetch(request);
	return await freshOrSaved(event, url, savedFilesName, isSmallFile);
}

globalThis.addEventListener('fetch', event => {
	const { request } = event;

	const url = new URL(request.url);
	if (url.origin != location.origin || url.pathname == versionFile) return;

	if (isSaved(request, url.pathname)) return event.respondWith(freshOrSaved(event, url, savedName));

	if (request.method != 'GET') return;

	if (request.mode == 'navigate' && !url.pathname.startsWith(raw)) {
		const res = fetchFromServer(request).catch(async e => {
			const hit = await caches.match(shell, { cacheName });
			if (hit) return hit;
			throw e;
		});
		return event.respondWith(res);
	}

	if (url.pathname.startsWith(raw)) return event.respondWith(getFile(event, url));

	if (!precache.has(url.pathname)) return;

	event.respondWith(maybeCached(request));
});

globalThis.addEventListener('push', event => {
	const notification = event.data?.json() as PushNotification | undefined;
	if (!notification?.title) return;

	const { title, url, ...options } = notification;
	event.waitUntil(globalThis.registration.showNotification(title, { ...options, data: { url } }));
});

async function open(url: string): Promise<void> {
	const windows = await globalThis.clients.matchAll({ type: 'window', includeUncontrolled: true });
	const existing = windows.find(client => client.url == url);
	if (existing) await existing.focus();
	else await globalThis.clients.openWindow(url);
}

globalThis.addEventListener('notificationclick', event => {
	event.notification.close();
	const url = new URL(event.notification.data?.url ?? '/', location.origin).href;
	event.waitUntil(open(url));
});

async function resubscribe(event: PushSubscriptionChangeEvent): Promise<void> {
	const subscription =
		event.newSubscription ??
		(event.oldSubscription && (await globalThis.registration.pushManager.subscribe(event.oldSubscription.options)));
	if (!subscription) return;

	await fetch(resolve('api/session/push'), {
		method: 'PUT',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(subscription),
	});
}

globalThis.addEventListener('pushsubscriptionchange', event => event.waitUntil(resubscribe(event)));

globalThis.addEventListener('message', (event: ExtendableMessageEvent & { data: PageMessage }) => {
	if (!event.data) console.warn('Ignoring invalid message (no data)');

	switch (event.data?.type) {
		case 'status':
			event.source?.postMessage(status);
			break;
		case 'activate':
			console.log('activating update');
			void globalThis.skipWaiting();
			break;
	}
});

console.log('version is', version);
