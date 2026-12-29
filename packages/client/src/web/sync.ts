import type { SyncDiffObject } from '@axium/core';
import feature from '@axium/core/features';
import { debug, errorText } from 'ioium';
import { SyncStore, type ObjectType, type PendingChange, type StoredSync, type SyncChanges, type SyncStorage } from '../sync.js';

/** Holds each object as JSON, under the key of its sync store and its ID */
const objectsName = 'objects';

/** Holds everything but the objects of each sync store under its key, and each pending change under that key and its ID */
const statesName = 'states';

function result<T>(request: IDBRequest<T>): Promise<T> {
	const { promise, resolve, reject } = Promise.withResolvers<T>();
	request.onsuccess = () => resolve(request.result);
	request.onerror = () => reject(request.error!);
	return promise;
}

function completed(transaction: IDBTransaction): Promise<void> {
	const { promise, resolve, reject } = Promise.withResolvers<void>();
	transaction.oncomplete = () => resolve();
	transaction.onabort = () => reject(transaction.error!);
	return promise;
}

let opened: Promise<IDBDatabase> | undefined;

function database(): Promise<IDBDatabase> {
	if (opened) return opened;
	const request = indexedDB.open('axium-sync', 1);
	request.onupgradeneeded = () => {
		request.result.createObjectStore(objectsName);
		request.result.createObjectStore(statesName);
	};
	return (opened = result(request));
}

/** Keeps a sync store's state in the browser's database, with a record for each object. */
class DatabaseStorage implements SyncStorage {
	/** Matches the objects of this sync store */
	private readonly range: IDBKeyRange;

	constructor(private readonly key: string) {
		this.range = IDBKeyRange.bound([key], [key, []]);
	}

	public async read(): Promise<unknown> {
		const transaction = (await database()).transaction([objectsName, statesName]);
		const [state, objects, pending] = await Promise.all([
			result(transaction.objectStore(statesName).get(this.key)),
			result<string[]>(transaction.objectStore(objectsName).getAll(this.range)),
			result<PendingChange[]>(transaction.objectStore(statesName).getAll(this.range)),
		]);
		pending.sort((first, second) => first.time.getTime() - second.time.getTime());
		return state && { ...state, objects: JSON.parse(`[${objects.join()}]`), pending };
	}

	public async isPending(id: string): Promise<boolean> {
		const states = (await database()).transaction(statesName).objectStore(statesName);
		return !!(await result(states.count([this.key, id])));
	}

	public async write({ objects, pending: _pending, ...state }: StoredSync, changes?: SyncChanges): Promise<void> {
		const transaction = (await database()).transaction([objectsName, statesName], 'readwrite');
		const done = completed(transaction);
		const states = transaction.objectStore(statesName);
		const stored = transaction.objectStore(objectsName);
		const put = (object: SyncDiffObject) => stored.put(JSON.stringify(object), [this.key, object.id]);

		// Other tabs can have pending changes too, so only the ones that changed here are touched
		for (const change of changes?.pending?.saved ?? []) states.put({ ...change }, [this.key, change.id]);
		for (const id of changes?.pending?.removed ?? []) states.delete([this.key, id]);

		const existing: Omit<StoredSync, 'objects' | 'pending'> | undefined = await result(states.get(this.key));

		if (!changes || !existing) {
			stored.delete(this.range);
			for (const object of objects) put(object);
			states.put(state, this.key);
		} else if (existing.index <= state.index) {
			for (const object of changes.changed) put(object);
			for (const id of changes.removed) stored.delete([this.key, id]);
			states.put(state, this.key);
		}
		// Otherwise another tab has already stored newer objects

		await done;
	}
}

const stores = new Map<string, SyncStore>();

/**
 * A user's synced objects, saved in the browser when it can also open the site offline.
 * They are forgotten once the user is logged out.
 */
export function savedSyncStore(userId: string, types: string[]): SyncStore {
	const key = [userId, ...types.toSorted()].join(':');
	const existing = stores.get(key);
	if (existing) return existing;

	const store = new SyncStore({ types, storage: feature('pwa') ? new DatabaseStorage(key) : undefined });
	stores.set(key, store);
	return store;
}

/** Changes to things that aren't synced, which are kept in the browser until they can be sent */
export function savedChangeQueue(userId: string, name: string): SyncStore {
	const key = [userId, 'queue', name].join(':');
	const existing = stores.get(key);
	if (existing) return existing;

	const store = new SyncStore({ types: [], objects: [], storage: feature('pwa') ? new DatabaseStorage(key) : undefined });
	stores.set(key, store);
	return store;
}

/** Waits for a sync store to have objects, getting them from the server when none are saved. */
export async function readySyncStore(store: SyncStore): Promise<SyncStore> {
	await store.loaded;
	if (!store.ready) await store.pull();
	return store;
}

/**
 * The sync store with an object, for a page about only that object.
 * Objects the user can open but that aren't synced for them, such as from a public link, get a store of their own.
 */
export async function syncStoreWith<T extends ObjectType>(
	store: SyncStore | null,
	type: T,
	id: string,
	get: () => Promise<{ id: string }>
): Promise<SyncStore> {
	if (store) await readySyncStore(store).catch(error => debug('Could not get synced objects:', errorText(error)));
	if (store?.find(type, id)) return store;
	const object = await get();
	return new SyncStore({ types: [type], objects: [{ ...object, $type: type }] });
}

export async function forgetSavedObjects(): Promise<void> {
	try {
		const transaction = (await database()).transaction([objectsName, statesName], 'readwrite');
		transaction.objectStore(objectsName).clear();
		transaction.objectStore(statesName).clear();
		await completed(transaction);
	} catch (error) {
		debug('Could not forget saved objects:', errorText(error));
	}
}
