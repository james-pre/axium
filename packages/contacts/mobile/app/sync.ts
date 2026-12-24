import type { SyncStore } from '@axium/client/sync';
import type { AccountInfo } from '@axium/mobile/account';
import { accountSyncStore } from '@axium/mobile/sync';
import { syncedTypes } from '@axium/contacts/client/sync';

/** The account's contacts, saved on the device so they are available offline */
export function contactSync(account: AccountInfo): SyncStore {
	return accountSyncStore(account, syncedTypes);
}
