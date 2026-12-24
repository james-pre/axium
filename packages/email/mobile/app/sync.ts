import type { SyncStore } from '@axium/client/sync';
import { syncedTypes } from '@axium/email/client/sync';
import type { AccountInfo } from '@axium/mobile/account';
import { accountSyncStore } from '@axium/mobile/sync';

/** The account's messages without their formatted content, saved on the device so they are available offline */
export function emailSync(account: AccountInfo): SyncStore {
	return accountSyncStore(account, syncedTypes);
}
