import { schemas, type SyncStore } from '@axium/client/sync';
import type { AccountInfo } from '@axium/mobile/account';
import { accountSyncStore } from '@axium/mobile/sync';
import { StorageItemMetadata } from '@axium/storage/common';

declare module '@axium/client/sync' {
	interface $Objects {
		storage: StorageItemMetadata;
	}
}

schemas.set('storage', StorageItemMetadata);

/** The account's storage items, saved on the device so they are available offline */
export function storageSync(account: AccountInfo): SyncStore {
	return accountSyncStore(account, ['storage']);
}
