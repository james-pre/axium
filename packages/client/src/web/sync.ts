import type { SyncDiffObject } from '@axium/core';
import feature from '@axium/core/features';
import { debug, errorText } from 'ioium';
import { SyncStore, type StoredSync, type SyncChanges, type SyncStorage } from '../sync.js';

/** Holds each object as JSON, under the key of its sync store and its ID */
const objectsName = 'objects';

/** Holds everything but the objects of each sync store under its key */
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
		const [state, objects] = await Promise.all([
			result(transaction.objectStore(statesName).get(this.key)),
			result<string[]>(transaction.objectStore(objectsName).getAll(this.range)),
		]);
		return state && { ...state, objects: JSON.parse(`[${objects.join()}]`) };
	}

	public async write({ objects, ...state }: StoredSync, changes?: SyncChanges): Promise<void> {
		const transaction = (await database()).transaction([objectsName, statesName], 'readwrite');
		const done = completed(transaction);
		const states = transaction.objectStore(statesName);
		const stored = transaction.objectStore(objectsName);
		const put = (object: SyncDiffObject) => stored.put(JSON.stringify(object), [this.key, object.id]);

		const existing: Omit<StoredSync, 'objects'> | undefined = await result(states.get(this.key));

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

/**
 * A user's synced objects, saved in the browser when it can also open the site offline.
 * They are forgotten once the user is logged out.
 */
export function savedSyncStore(userId: string, types: string[]): SyncStore {
	const key = [userId, ...types.toSorted()].join(':');
	return new SyncStore({ types, storage: feature('pwa') ? new DatabaseStorage(key) : undefined });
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
