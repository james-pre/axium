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
// oxlint-disable-next-line typescript/no-unnecessary-type-parameters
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

/** A change made on this device that the server hasn't accepted yet */
export const PendingChange = z.object({
	id: z.uuid(),
	/** Which kind of change this is, from {@link defineChange} */
	name: z.string(),
	/** What to change, as JSON data */
	input: z.unknown(),
	/** When the change was made, which is different for each one */
	time: z.coerce.date(),
	/** How many times the server failed to handle it */
	failures: z.int().default(0),
});
export interface PendingChange extends z.infer<typeof PendingChange> {}

export const StoredSync = SyncState.extend({
	types: z.string().array().optional(),
	pending: PendingChange.array().default([]).catch([]),
});

/** Sync state along with the types it was synced with and the changes the server doesn't have yet */
export interface StoredSync extends z.infer<typeof StoredSync> {}

/** Synced objects by ID, for changes to look up and update */
export class LocalObjects {
	protected readonly objects: Map<string, SyncDiffObject>;

	public constructor(objects: SyncDiffObject[]) {
		this.objects = new Map(objects.map(object => [object.id, object]));
	}

	public all(): SyncDiffObject[] {
		return [...this.objects.values()];
	}

	public get<T extends ObjectType>(type: T): SyncedObject<T>[] {
		return objectsOf(this.all(), type);
	}

	public find<T extends ObjectType>(type: T, id: string): SyncedObject<T> | undefined {
		const object = this.objects.get(id);
		return object && objectsOf([object], type)[0];
	}

	public put<T extends ObjectType>(type: T, ...objects: SyncedObject<T>[]): void {
		for (const object of objects) this.objects.set(object.id, { ...object, $type: type });
	}

	public remove(...ids: string[]): void {
		for (const id of ids) this.objects.delete(id);
	}
}

/** What the server has after accepting a change */
export interface ChangeResult {
	updated?: SyncDiffObject[];
	deleted?: string[];
	/** The ID of what was created, which older servers choose themselves */
	id?: string;
}

/** The result of a change the server answered with its copies of some objects */
export function saved<T extends ObjectType>(type: T, ...objects: SyncedObject<T>[]): ChangeResult {
	return { updated: objects.map(object => ({ ...object, $type: type })) };
}

export interface ChangeOptions<Input> {
	input: z.ZodType<Input>;
	/** Makes the change to the objects on this device, which happens again whenever the server's copies change */
	apply(this: void, objects: LocalObjects, input: Input, time: Date): void;
	/**
	 * Sends the change to the server. Doing this again has to be harmless, since the response can be lost.
	 * @param objects The server's copies
	 */
	send(this: void, input: Input, objects: LocalObjects): Promise<ChangeResult>;
	/** Combines this with the change made right before it, or results in nothing when they are for different things */
	merge?(this: void, previous: Input, next: Input): Input | undefined;
}

/** A kind of change that can be made without a connection */
export interface Change<Input> extends ChangeOptions<Input> {
	name: string;
}

const definitions = new Map<string, Change<any>>();

/** @param name Identifies this kind of change in storage */
export function defineChange<Input>(name: string, options: ChangeOptions<Input>): Change<Input> {
	const change = { name, ...options };
	definitions.set(name, change);
	return change;
}

/** The fields of `next` that are different from `current` */
export function changedFields<T extends object>(current: Partial<T>, next: T): Partial<T> {
	const isSame = (key: string) => JSON.stringify(current[key as keyof T] ?? null) == JSON.stringify(next[key as keyof T] ?? null);
	return Object.fromEntries(Object.entries(next).filter(([key]) => !isSame(key))) as Partial<T>;
}

/** Waits for something to be deleted, which the server may already have done */
export async function deleted(request: Promise<unknown>, ...ids: string[]): Promise<ChangeResult> {
	await request.catch(error => {
		if (error?.status != 404) throw error;
	});
	return { deleted: ids };
}

/** What is different about some sync state since it was last stored */
export interface SyncChanges {
	/** Objects that were added or updated */
	changed: SyncDiffObject[];
	/** IDs of objects that no longer exist, which may include ones that were never stored */
	removed: string[];
	pending?: {
		/** Pending changes that were added or updated */
		saved?: PendingChange[];
		/** IDs of pending changes that are done */
		removed?: string[];
	};
}

/** Where a {@link SyncStore} keeps its state between runs */
export interface SyncStorage {
	/** Reads what was last written, which is checked before it is used */
	read(): unknown;
	/** @param changes What to update, or nothing when the whole state is new */
	write(state: StoredSync, changes?: SyncChanges): void | Promise<void>;
	/** Whether a change still has to be sent, when something else using the storage may have done that */
	isPending?(id: string): Promise<boolean>;
}

export interface SyncStoreOptions {
	/** Only sync objects of these types */
	types?: string[];
	/** Without this, changes can't be made while offline */
	storage?: SyncStorage;
	/** Objects to use instead of getting them from the server */
	objects?: SyncDiffObject[];
}

export type SyncStatus = 'synced' | 'offline' | 'downloading' | 'uploading';

/** How long to wait for the server to accept a change before leaving it to finish in the background, in milliseconds */
const patience = 3000;

/** How many times the server can fail to handle a change before giving up on it */
const maxFailures = 5;

/** Statuses that say nothing about the change itself */
const unrelatedStatuses = [401, 408, 429, 503];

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
	/** Changes the server doesn't have yet, oldest first */
	protected pending: PendingChange[] = [];
	/** The pending change being sent */
	protected sending?: PendingChange;
	protected flushing?: Promise<void>;
	/** What is waiting for pending changes, by the ID of the change */
	protected waiting = new Map<string, Set<PromiseWithResolvers<void>>>();
	protected refusedListeners = new Set<(error: unknown) => void>();
	/** The objects with pending changes made to them */
	protected local?: LocalObjects;
	/** IDs older servers chose, by the ones used on this device */
	protected serverIds = new Map<string, string>();

	/** Resolves once the saved objects are available, which is right away unless reading storage is asynchronous */
	public readonly loaded: Promise<void>;

	public constructor(public readonly options: SyncStoreOptions = {}) {
		if (options.objects) {
			this.state = { objects: options.objects, index: 0n };
			this.offline = false;
		}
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
			const { types, pending, ...state } = StoredSync.parse(stored);
			if (!sameTypes(types, this.options.types)) return;
			this.state = state;
			this.pending = pending;
			this.local = undefined;
			if (isAsync) this.notify();
		} catch (e) {
			io.warn('Ignoring invalid stored sync state:', io.errorText(e));
		}
	}

	protected async save(changes?: SyncChanges): Promise<void> {
		if (!this.state) return;

		try {
			await this.options.storage?.write({ ...this.state, types: this.options.types, pending: this.pending }, changes);
		} catch (e) {
			io.error('Could not save sync state:', io.errorText(e));
		}
	}

	/** @param changes What changed, or nothing when every object was replaced */
	protected changed(changes?: SyncChanges): void {
		this.local = undefined;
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
		return this.offline || this.pending.length ? 'offline' : 'synced';
	}

	/** What pending changes of a kind are about, oldest first */
	public pendingOf<Input>(change: Change<Input>): { input: Input; time: Date }[] {
		const pending = this.pending.filter(({ name }) => name == change.name);
		return pending.map(({ input, time }) => ({ input: change.input.parse(input), time }));
	}

	/** How many changes the server doesn't have yet */
	public get pendingCount(): number {
		return this.pending.length;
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

	/** The objects with every pending change made to them */
	protected get objects(): LocalObjects {
		if (this.local) return this.local;

		const objects = new LocalObjects(this.state?.objects ?? []);
		for (const { name, input, time } of this.pending) {
			try {
				const change = definitions.get(name);
				change?.apply(objects, change.input.parse(input), time);
			} catch (e) {
				io.warn(`Could not show pending ${name} change:`, io.errorText(e));
			}
		}
		return (this.local = objects);
	}

	public get<T extends ObjectType>(type: T): SyncedObject<T>[] {
		return this.objects.get(type);
	}

	/** The ID an object has now, since older servers choose another one than what was used on this device */
	public currentId(id: string): string {
		return this.serverIds.get(id) ?? id;
	}

	public find<T extends ObjectType>(type: T, id: string): SyncedObject<T> | undefined {
		return this.objects.find(type, this.currentId(id));
	}

	/** The server's copies of objects, without pending changes */
	public getSynced<T extends ObjectType>(type: T): SyncedObject<T>[] {
		return this.state ? objectsOf(this.state.objects, type) : [];
	}

	/**
	 * Makes a change on this device and sends it to the server, now or once it can be reached.
	 * This fails when the server refuses the change right away, which undoes it. Later refusals go to {@link onRefused}.
	 */
	public async change<Input>(change: Change<Input>, input: Input): Promise<void> {
		await this.loaded;
		if (!this.state) await this.pull();

		const data = JSON.parse(this.withServerIds(JSON.stringify(input)));
		const parsed = change.input.parse(data);

		const last = this.pending.at(-1);
		const merged =
			last && last != this.sending && last.name == change.name ? change.merge?.(change.input.parse(last.input), parsed) : undefined;

		const time = new Date(Math.max(Date.now(), last ? last.time.getTime() + 1 : 0));
		const entry: PendingChange = merged
			? Object.assign(last!, { input: JSON.parse(JSON.stringify(merged)), time })
			: { id: crypto.randomUUID(), name: change.name, input: data, time, failures: 0 };
		if (!merged) this.pending.push(entry);
		this.changed({ changed: [], removed: [], pending: { saved: [entry] } });

		if (this.offline && this.options.storage) {
			this.statusChanged();
			this.flushing ??= this.sendPending();
			return;
		}

		const waiter = Promise.withResolvers<void>();
		const waiters = this.waiting.get(entry.id) ?? new Set();
		this.waiting.set(entry.id, waiters.add(waiter));
		const timeout =
			this.options.storage &&
			setTimeout(() => {
				waiters.delete(waiter);
				waiter.resolve();
			}, patience);

		this.flushing ??= this.sendPending();
		await waiter.promise.finally(() => clearTimeout(timeout));
	}

	protected withServerIds(json: string): string {
		for (const [id, serverId] of this.serverIds) json = json.replaceAll(id, serverId);
		return json;
	}

	/** Runs a listener when the server refuses a change that nothing is waiting for anymore. */
	public onRefused(listener: (error: unknown) => void): () => void {
		this.refusedListeners.add(listener);
		return () => this.refusedListeners.delete(listener);
	}

	/** Sends pending changes in order until there are none left or the server can't be reached. */
	public async flush(): Promise<void> {
		// Something that is already running may still fail because of an earlier lost connection
		if (this.flushing) await this.flushing;
		await this.loaded;
		if (this.pending.length) await (this.flushing ??= this.sendPending());
	}

	protected async sendPending(): Promise<void> {
		await this.loaded;
		let error: unknown;

		try {
			if (!this.pending.length) return;
			// Changes are made to the latest copies, so other people's changes aren't undone
			if (this.pulling || (this.offline && !this.options.objects)) await this.pull();

			while (this.pending.length) {
				this.sending = this.pending[0];
				await this.write(() => this.sendChange(this.sending!));
			}
		} catch (e) {
			error = e;
			io.debug('Could not send pending changes:', io.errorText(e));
		} finally {
			this.sending = undefined;
			this.flushing = undefined;
			if (error && !this.options.storage) for (const entry of [...this.pending]) this.refuse(entry, error);
			for (const waiters of this.waiting.values()) for (const waiter of waiters) waiter.resolve();
			this.waiting.clear();
			this.statusChanged();
		}
	}

	/** Sends a pending change, failing only when it has to be sent again later. */
	protected async sendChange(entry: PendingChange): Promise<void> {
		const { storage } = this.options;
		if (storage?.isPending && !(await storage.isPending(entry.id))) return this.finish(entry);

		const change = definitions.get(entry.name);
		if (!change) {
			io.warn(`Ignoring pending change of unknown kind ${entry.name}`);
			return this.finish(entry);
		}

		let input: { id?: string }, result: ChangeResult;
		try {
			input = change.input.parse(entry.input);
			result = await change.send(input, new LocalObjects(this.state!.objects));
		} catch (error: any) {
			if (!this.shouldRetry(entry, error)) return this.refuse(entry, error);
			throw error;
		}

		if (result.id && input.id && result.id != input.id) {
			this.serverIds.set(input.id, result.id);
			for (const other of this.pending) other.input = JSON.parse(this.withServerIds(JSON.stringify(other.input)));
		}
		this.finish(entry, result);
	}

	/** Whether a change that could not be sent may work later, counting how often the server failed to handle it */
	protected shouldRetry(entry: PendingChange, error: any): boolean {
		if (error instanceof NetworkError || unrelatedStatuses.includes(error?.status)) return true;
		if (!(error instanceof Error) || error instanceof z.ZodError) return false;
		const { status } = error as { status?: number };
		if (status && status < 500) return false;

		entry.failures++;
		void this.save({ changed: [], removed: [], pending: { saved: [entry] } });
		return entry.failures < maxFailures;
	}

	/** Removes a pending change the server is done with. */
	protected finish(entry: PendingChange, { updated = [], deleted = [], id }: ChangeResult = {}): void {
		this.pending = this.pending.filter(other => other != entry);
		const changes = this.merge({ created: [], updated, deleted, index: this.state!.index });
		this.changed({ ...changes, pending: { saved: id ? this.pending : [], removed: [entry.id] } });

		for (const waiter of this.waiting.get(entry.id) ?? []) waiter.resolve();
		this.waiting.delete(entry.id);
	}

	/** Undoes a change the server didn't accept. */
	protected refuse(entry: PendingChange, error: unknown): void {
		const waiters = this.waiting.get(entry.id);
		this.waiting.delete(entry.id);
		this.finish(entry);

		if (waiters?.size) {
			for (const waiter of waiters) waiter.reject(error);
			return;
		}

		io.warn(`The server refused a ${entry.name} change:`, io.errorText(error));
		for (const listener of this.refusedListeners) listener(error);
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
		while (this.pulling) {
			// One that is already running may still fail because of an earlier lost connection
			const isDone = await this.pulling.then(
				() => true,
				() => false
			);
			if (isDone && !restart) return;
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

		if (this.pending.length) void this.flush();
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
