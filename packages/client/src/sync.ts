import type { SyncDiff, SyncDiffObject } from '@axium/core';
import { SyncState } from '@axium/core';
import * as io from 'ioium';
import * as z from 'zod';
import { fetchAPI, NetworkError } from './requests.js';
import { addListener, onConnect, onConnectionLost } from './socket.js';

/** Synced object types by name, which plugins add to with declaration merging */
export interface $Objects {}

export type ObjectType = keyof $Objects extends never ? string : keyof $Objects;

export type SyncedObject<T extends ObjectType> = (T extends keyof $Objects ? $Objects[T] : SyncDiffObject) & { id: string };

/** Schemas used to parse synced objects, by object type */
export const schemas = new Map<string, z.ZodObject<{ id: z.ZodUUID }>>();

/** Parse a synced object using the schema for its type. Objects without a schema are passed through. */
export function parseObject<T extends SyncDiffObject>(object: SyncDiffObject): T {
	const schema = schemas.get(object.$type);
	if (!schema) return object as T;
	return Object.assign(schema.parse(object), { $type: object.$type }) as T;
}

export interface ApplyDiffOptions<T> {
	/** Only apply objects of this type */
	type?: string;
	/** Objects that don't match are removed instead of being added or updated */
	filter?(this: void, object: T): boolean;
}

/**
 *  Apply a diff to some synced objects, updating them in place.
 * Existing objects are updated in place, so bound references stay valid.
 */
export function applyDiff<T extends { id: string; $type?: string }>(objects: T[], diff: SyncDiff, options: ApplyDiffOptions<T> = {}): void {
	const { type, filter } = options;
	const deleted = new Set(diff.deleted);

	for (let i = objects.length - 1; i >= 0; i--) {
		if (deleted.has(objects[i].id)) objects.splice(i, 1);
	}

	const existing = new Map(objects.map(object => [object.id, object]));

	for (const incoming of [...diff.created, ...diff.updated]) {
		if (type && incoming.$type != type) continue;

		let object: T;
		try {
			object = parseObject<T & SyncDiffObject>(incoming);
		} catch (e) {
			io.warn(`Ignoring invalid ${incoming.$type} object from sync: ${io.errorText(e)}`);
			continue;
		}

		const current = existing.get(incoming.id);

		if (filter && !filter(object)) {
			if (current) objects.splice(objects.indexOf(current), 1);
			existing.delete(incoming.id);
			continue;
		}

		if (!current) {
			objects.push(object);
			existing.set(object.id, object);
			continue;
		}

		if (current.$type && current.$type != incoming.$type) {
			io.warn(`Type mismatch for synced object ${incoming.id}: currently ${current.$type}, incoming ${incoming.$type}`);
			continue;
		}

		Object.assign(current, object);
	}
}

const listeners = new Set<(diff: SyncDiff) => void>();

/**
 * Handle changes to synced objects pushed by the server.
 * The socket must be connected for these to be received.
 * @returns a function that removes the listener
 */
export function onSync(listener: (diff: SyncDiff) => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

addListener('sync', diff => {
	io.debug(`sync: ${diff.created.length} created, ${diff.updated.length} updated, ${diff.deleted.length} deleted`);

	for (const listener of listeners) {
		try {
			listener(diff);
		} catch (e) {
			io.error('Sync listener failed: ' + io.errorText(e));
		}
	}
});

/** The synced objects of a type, parsed using the schema for it. Invalid objects are left out. */
export function objectsOf<T extends ObjectType>(objects: SyncDiffObject[], type: T): SyncedObject<T>[] {
	const parsed: SyncedObject<T>[] = [];

	for (const object of objects) {
		if (object.$type != type) continue;
		try {
			parsed.push(parseObject(object));
		} catch (e) {
			io.warn(`Ignoring invalid synced ${type} object ${object.id}: ${io.errorText(e)}`);
		}
	}

	return parsed;
}

/** Applies a diff to some sync state, advancing its index. */
export function applyToState(state: SyncState, diff: SyncDiff): void {
	applyDiff(state.objects, diff);
	if (diff.index > state.index) state.index = diff.index;
}

/** The changes since some sync state, or new state when there is none or the server is behind it */
async function fetchChanges(state: SyncState | undefined, types?: string[]): Promise<SyncState | SyncDiff> {
	if (!state) return await fetchAPI('GET', 'sync/init', { types });
	const diff = await fetchAPI('GET', 'sync', { since: state.index, types });
	return diff.index < state.index ? await fetchAPI('GET', 'sync/init', { types }) : diff;
}

/**
 * Brings some sync state up to date with the server, updating it in place.
 * Without state, or when the server is behind it, this starts over with every object.
 * @param types Only sync objects of these types
 */
export async function pull(state?: SyncState, types?: string[]): Promise<SyncState> {
	const changes = await fetchChanges(state, types);
	if ('objects' in changes) return changes;
	applyToState(state!, changes);
	return state!;
}

/** Whether some sync state has every change the server has. */
export async function isCurrent(state: SyncState): Promise<boolean> {
	const { index } = await fetchAPI('GET', 'sync/metadata');
	return index == state.index;
}

export const StoredSync = SyncState.extend({ types: z.string().array().optional() });

/** Sync state along with the types it was synced with */
export interface StoredSync extends z.infer<typeof StoredSync> {}

/** What is different about some sync state since it was last stored */
export interface SyncChanges {
	/** Objects that were added or updated */
	changed: SyncDiffObject[];
	/** IDs of objects that no longer exist, which may include ones that were never stored */
	removed: string[];
}

/** Where a {@link SyncStore} keeps its state between runs */
export interface SyncStorage {
	/** Reads what was last written, which is checked before it is used */
	read(): unknown;
	/** @param changes What to update, or nothing when the whole state is new */
	write(state: StoredSync, changes?: SyncChanges): void | Promise<void>;
}

export interface SyncStoreOptions {
	/** Only sync objects of these types */
	types?: string[];
	storage?: SyncStorage;
}

export type SyncStatus = 'synced' | 'offline' | 'downloading' | 'uploading';

function sameTypes(a?: string[], b?: string[]): boolean {
	return a?.toSorted().join() === b?.toSorted().join();
}

/**
 * Synced objects that are kept up to date with the server and saved to storage, so they are available offline.
 * Changes pushed during a pull are applied after it, so older copies never replace newer ones.
 */
export class SyncStore {
	protected state?: SyncState;
	protected pulling?: Promise<unknown>;
	/** Changes pushed by the server during a pull */
	protected deferred: SyncDiff[] = [];
	protected listeners = new Set<() => void>();
	/** How many writes are running */
	protected writes = 0;
	/** Whether the server could not be reached, or has not been yet */
	protected offline = true;
	protected statusListeners = new Set<(status: SyncStatus) => void>();
	protected lastStatus?: SyncStatus;

	/** Resolves once the saved objects are available, which is right away unless reading storage is asynchronous */
	public readonly loaded: Promise<void>;

	public constructor(public readonly options: SyncStoreOptions = {}) {
		this.loaded = this.load();
	}

	/** Whether there are objects, from storage or the server */
	public get ready(): boolean {
		return !!this.state;
	}

	/** Loads the state saved in storage, ignoring it if it was synced with different types. */
	protected async load(): Promise<void> {
		try {
			const reading = this.options.storage?.read();
			const isAsync = reading instanceof Promise;
			const stored = isAsync ? await reading : reading;
			if (!stored) return;
			const { types, ...state } = StoredSync.parse(stored);
			if (!sameTypes(types, this.options.types)) return;
			this.state = state;
			if (isAsync) this.notify();
		} catch (e) {
			io.warn('Ignoring invalid stored sync state:', io.errorText(e));
		}
	}

	protected async save(changes?: SyncChanges): Promise<void> {
		if (!this.state) return;

		try {
			await this.options.storage?.write({ ...this.state, types: this.options.types }, changes);
		} catch (e) {
			io.error('Could not save sync state:', io.errorText(e));
		}
	}

	/** @param changes What changed, or nothing when every object was replaced */
	protected changed(changes?: SyncChanges): void {
		void this.save(changes);
		this.notify();
	}

	protected notify(): void {
		for (const listener of this.listeners) {
			try {
				listener();
			} catch (e) {
				io.error('Sync store listener failed:', io.errorText(e));
			}
		}
	}

	/**
	 * Runs a listener whenever the objects change.
	 * @returns a function that removes the listener
	 */
	public onChange(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	public get status(): SyncStatus {
		if (this.writes) return 'uploading';
		if (this.pulling) return 'downloading';
		return this.offline ? 'offline' : 'synced';
	}

	protected statusChanged(): void {
		const { status } = this;
		if (status == this.lastStatus) return;
		this.lastStatus = status;

		for (const listener of this.statusListeners) {
			try {
				listener(status);
			} catch (e) {
				io.error('Sync status listener failed:', io.errorText(e));
			}
		}
	}

	/**
	 * Runs a listener with the current status, then whenever it changes.
	 * @returns a function that removes the listener
	 */
	public onStatus(listener: (status: SyncStatus) => void): () => void {
		this.statusListeners.add(listener);
		listener(this.status);
		return () => this.statusListeners.delete(listener);
	}

	protected setOffline(offline: boolean): void {
		this.offline = offline;
		this.statusChanged();
	}

	/** Runs a change through the API, so the status shows it uploading and whether the server was reached. */
	public async write<T>(change: () => Promise<T>): Promise<T> {
		this.writes++;
		this.statusChanged();

		try {
			const result = await change();
			this.offline = false;
			return result;
		} catch (e) {
			if (e instanceof NetworkError) this.offline = true;
			throw e;
		} finally {
			this.writes--;
			this.statusChanged();
		}
	}

	public get<T extends ObjectType>(type: T): SyncedObject<T>[] {
		return this.state ? objectsOf(this.state.objects, type) : [];
	}

	/** Whether an object is of a type this store syncs, since servers without type filtering send every type */
	protected wanted = (object: SyncDiffObject): boolean => !this.options.types || this.options.types.includes(object.$type);

	/** Applies a diff without notifying listeners, returning what changed. */
	protected merge(diff: SyncDiff): SyncChanges {
		const created = diff.created.filter(this.wanted);
		const updated = diff.updated.filter(this.wanted);
		applyToState(this.state!, { ...diff, created, updated });

		const ids = new Set([...created, ...updated].map(object => object.id));
		return { changed: ids.size ? this.state!.objects.filter(object => ids.has(object.id)) : [], removed: diff.deleted };
	}

	/** Whether a diff has changes that aren't in the state yet */
	protected isNew(diff: SyncDiff): boolean {
		return !!this.state && diff.index > this.state.index;
	}

	/** Applies changes pushed by the server. */
	public apply(diff: SyncDiff): void {
		if (this.pulling) {
			this.deferred.push(diff);
			return;
		}

		if (this.isNew(diff)) this.changed(this.merge(diff));
	}

	/**
	 * Brings the objects up to date with the server, joining a pull that is already running.
	 * @param restart Get every object again, such as after access to some of them changed
	 */
	public async pull(restart: boolean = false): Promise<void> {
		if (this.pulling) {
			await this.pulling;
			if (!restart) return;
		}

		const pulling = this.loaded.then(() => fetchChanges(restart ? undefined : this.state, this.options.types));
		this.pulling = pulling;
		this.statusChanged();

		try {
			const result = await pulling;
			this.offline = false;
			if ('objects' in result) {
				this.state = { objects: result.objects.filter(this.wanted), index: result.index };
				this.changed();
			} else this.changed(this.merge(result));
		} catch (e) {
			this.offline = true;
			throw e;
		} finally {
			this.pulling = undefined;
			for (const diff of this.deferred.splice(0)) if (this.isNew(diff)) this.changed(this.merge(diff));
			this.statusChanged();
		}
	}

	/**
	 * Keeps objects changed through the API until the server's copies arrive.
	 * The index stays the same, so the next pull still gets the server's copies.
	 */
	public put<T extends ObjectType>(type: T, ...objects: SyncedObject<T>[]): void {
		if (!this.state) return;
		const updated = objects.map(object => ({ ...object, $type: type }));
		this.changed(this.merge({ created: [], updated, deleted: [], index: this.state.index }));
	}

	/** Removes objects deleted through the API, like {@link put}. */
	public remove(...ids: string[]): void {
		if (!this.state) return;
		this.changed(this.merge({ created: [], updated: [], deleted: ids, index: this.state.index }));
	}

	/**
	 * Applies changes pushed over the socket, and pulls whenever it connects to catch up on what was missed.
	 * The store counts as offline while the socket has lost its connection.
	 * @returns a function that stops watching
	 */
	public watch(): () => void {
		const stopSync = onSync(diff => this.apply(diff));
		const stopConnect = onConnect(() => void this.pull().catch(e => io.warn('Could not pull synced objects:', io.errorText(e))));
		const stopLost = onConnectionLost(() => this.setOffline(true));

		return () => {
			stopSync();
			stopConnect();
			stopLost();
		};
	}
}
