import { syncedTypes } from '@axium/ai/client/sync';
import type { SyncStore } from '@axium/client/sync';
import type { AccountInfo } from '@axium/mobile/account';
import { accountSyncStore } from '@axium/mobile/sync';

/** The account's conversations without their messages, saved on the device so they are available offline */
export function conversationSync(account: AccountInfo): SyncStore {
	return accountSyncStore(account, syncedTypes);
}
