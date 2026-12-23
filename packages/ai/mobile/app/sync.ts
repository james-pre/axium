import { Conversation } from '@axium/ai/common';
import { schemas, type SyncStore } from '@axium/client/sync';
import type { AccountInfo } from '@axium/mobile/account';
import { accountSyncStore } from '@axium/mobile/sync';

declare module '@axium/client/sync' {
	interface $Objects {
		ai_conversations: Conversation;
	}
}

schemas.set('ai_conversations', Conversation);

/** The account's conversations without their messages, saved on the device so they are available offline */
export function conversationSync(account: AccountInfo): SyncStore {
	return accountSyncStore(account, ['ai_conversations']);
}
