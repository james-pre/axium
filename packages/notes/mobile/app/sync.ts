import { schemas, type SyncStore } from '@axium/client/sync';
import type { AccountInfo } from '@axium/mobile/account';
import { accountSyncStore } from '@axium/mobile/sync';
import { Note } from '@axium/notes/common';

declare module '@axium/client/sync' {
	interface $Objects {
		notes: Note;
	}
}

schemas.set('notes', Note);

/** The account's notes, saved on the device so they are available offline */
export function noteSync(account: AccountInfo): SyncStore {
	return accountSyncStore(account, ['notes']);
}
