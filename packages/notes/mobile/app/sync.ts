import type { SyncStore } from '@axium/client/sync';
import type { AccountInfo } from '@axium/mobile/account';
import { accountSyncStore } from '@axium/mobile/sync';
import { syncedTypes } from '@axium/notes/client/sync';

/** The account's notes, saved on the device so they are available offline */
export function noteSync(account: AccountInfo): SyncStore {
	return accountSyncStore(account, syncedTypes);
}
