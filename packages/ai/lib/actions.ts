import { goto } from '$app/navigation';
import { page } from '$app/state';
import * as changes from '@axium/ai/client/sync';
import { text } from '@axium/client';
import type { SyncStore } from '@axium/client/sync';
import { toastStatus } from '@axium/client/toast';

export function renameConversation(sync: SyncStore, id: string, title: string): Promise<unknown> {
	return toastStatus(changes.updateConversation(sync, id, { title }), text('ai.toast_renamed'));
}

/** Leave a conversation out of periodic memory updates, which can't be undone */
export function excludeFromMemory(sync: SyncStore, id: string): Promise<unknown> {
	return toastStatus(changes.updateConversation(sync, id, { tainted: true }), text('ai.toast_excluded'));
}

export function deleteConversation(sync: SyncStore, id: string): Promise<unknown> {
	return toastStatus(
		changes.deleteConversation(sync, id).then(async () => {
			if (page.params.id == id) await goto('/ai');
		}),
		text('ai.toast_deleted')
	);
}
