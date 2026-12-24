import type { SyncStore } from '@axium/client/sync';
import type { AccountInfo } from '@axium/mobile/account';
import { accountSyncStore } from '@axium/mobile/sync';
import { syncedTypes } from '@axium/tasks/client/sync';

/** The account's task lists, saved on the device so they are available offline */
export function taskSync(account: AccountInfo): SyncStore {
	return accountSyncStore(account, syncedTypes);
}
