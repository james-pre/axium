import * as preferences from '@axium/client/preferences';
import type { SyncStore } from '@axium/client/sync';
import type { AccountInfo } from '@axium/mobile/account';
import { clearUserTrash, deleteItem, getUserSyncs, getUserUsage, updateItemMetadata } from '@axium/storage/client';
import {
	StoragePreferences,
	type StorageItemMetadata,
	type StorageItemUpdate,
	type StorageSyncInfo,
	type UserStorage,
} from '@axium/storage/common';
import type ByteSize from '@james-pre/byte-size';
import { storageSync } from './sync';

export interface UploadProgress {
	label: string;
	uploaded: ByteSize;
	total: ByteSize;
}

export const store = $state<{
	items: StorageItemMetadata[];
	ready: boolean;
	syncs: StorageSyncInfo[];
	preferences: ReturnType<typeof StoragePreferences.parse>;
	upload: UploadProgress | null;
	usage: UserStorage | null;
}>({
	items: [],
	ready: false,
	syncs: [],
	preferences: StoragePreferences.parse({}),
	upload: null,
	usage: null,
});

let sync: SyncStore | undefined;

function render(): void {
	store.items = sync?.get('storage') ?? [];
	store.ready = !!sync?.ready;
}

/**
 * Shows the account's files, starting with the ones saved on the device.
 * @returns a function that stops showing changes
 */
export function openStorage(account: AccountInfo): () => void {
	sync = storageSync(account);
	render();
	return sync.onChange(render);
}

/** Brings the files, synced folders and preferences up to date, keeping the saved files when that fails, such as offline. */
export async function load(userId: string): Promise<void> {
	[, store.syncs, store.preferences] = await Promise.all([sync?.pull(), getUserSyncs(userId), preferences.get(userId, 'files')]);
}

/** Loads how much storage the user uses, and their largest files */
export async function loadUsage(userId: string): Promise<void> {
	store.usage = await getUserUsage(userId);
}

/** Sends a change to the server, which the sync indicator shows as uploading */
export function write<T>(change: () => Promise<T>): Promise<T> {
	return sync ? sync.write(change) : change();
}

/** Saves an item as the server returned it, so it is kept while offline. */
export function saveItem(item: StorageItemMetadata): void {
	sync?.put('storage', item);
}

export async function updateItem(item: StorageItemMetadata, changes: StorageItemUpdate): Promise<void> {
	saveItem(await write(() => updateItemMetadata(item.id, changes)));
}

export async function deleteItemForever(item: StorageItemMetadata): Promise<void> {
	await write(() => deleteItem(item.id));
	sync?.remove(item.id);
}

export async function emptyTrash(userId: string): Promise<void> {
	await write(() => clearUserTrash(userId));
	sync?.remove(...store.items.filter(item => item.trashedAt && item.userId == userId).map(item => item.id));
}

/** The folders containing an item, outermost first, as far up as the device knows */
export function parentsOf(item: StorageItemMetadata): StorageItemMetadata[] {
	const parents: StorageItemMetadata[] = [];
	for (let parentId = item.parentId; parentId;) {
		const parent = store.items.find(other => other.id == parentId);
		if (!parent) break;
		parents.unshift(parent);
		parentId = parent.parentId;
	}
	return parents;
}
