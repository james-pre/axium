import { connect, disconnect, type ConnectOptions } from '@axium/client/socket';
import { SyncStore, type SyncStorage } from '@axium/client/sync';
import { text } from '@james-pre/locales';
import { Application, ApplicationSettings, File, knownFolders, path } from '@nativescript/core';
import type { AccountInfo } from './account';
import { readJSON, writeJSON } from './files';
import { errorMessage, toast } from './ui';

export interface FileStorage extends SyncStorage {
	clear(): void;
}

/** Keeps a sync store's state in a file only the app can read. */
export function fileStorage(name: string): FileStorage {
	const filePath = path.join(knownFolders.documents().path, name + '.json');

	return {
		read: () => readJSON(filePath),
		write: state => writeJSON(filePath, state),
		clear: () => File.exists(filePath) && File.fromPath(filePath).removeSync(),
	};
}

const accountKey = 'sync.account';

const stores = new Map<string, SyncStore>();

/**
 * The synced objects of an account, saved on the device so they are available offline.
 * The saved objects are discarded when a different account uses the app.
 */
export function accountSyncStore(account: AccountInfo, types: string[]): SyncStore {
	const owner = `${account.userId}@${account.server}`;

	const existing = stores.get(owner);
	if (existing) return existing;

	const storage = fileStorage('sync');

	if (ApplicationSettings.getString(accountKey) != owner) {
		storage.clear();
		ApplicationSettings.setString(accountKey, owner);
	}

	const store = new SyncStore({ types, storage });
	store.onRefused(error => toast(text('mobile.sync.refused', { reason: errorMessage(error) })));
	stores.set(owner, store);
	return store;
}

function openSocket(options: ConnectOptions): void {
	connect({
		/**
		 * NativeScript has no WebSocket
		 * @todo figure out how to support web socket but with good battery impact
		 */
		transports: ['polling'],
		...options,
	}).catch(error => console.warn('Could not connect for live updates:', error));
}

/**
 * Keeps a connection for live updates while the app is in the foreground.
 * It is closed in the background, so it does not use battery there.
 * @returns a function that closes it
 */
export function connectWhileOpen(options: ConnectOptions = {}): () => void {
	const open = () => openSocket(options);

	Application.on(Application.resumeEvent, open);
	Application.on(Application.suspendEvent, disconnect);
	open();

	return () => {
		Application.off(Application.resumeEvent, open);
		Application.off(Application.suspendEvent, disconnect);
		disconnect();
	};
}

/**
 * Keeps a sync store up to date while the app is in the foreground, pulling when it connects and then applying changes as the server sends them.
 * @returns a function that stops syncing
 */
export function syncWhileOpen(store: SyncStore): () => void {
	const stopWatching = store.watch();
	const close = connectWhileOpen({ auth: { syncTypes: store.options.types } });

	return () => {
		close();
		stopWatching();
	};
}
