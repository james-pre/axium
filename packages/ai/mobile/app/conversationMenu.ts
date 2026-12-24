import { updateConversation } from '@axium/ai/client/sync';
import type { Conversation } from '@axium/ai/common';
import eyeSlash from '@axium/mobile/icons/eye-slash';
import pen from '@axium/mobile/icons/pen';
import trash from '@axium/mobile/icons/trash';
import { confirmAction, promptText, toast, type MenuItem } from '@axium/mobile/ui';
import { text } from '@james-pre/locales';
import { removeConversation, sync } from './store.svelte';

/** The actions for a saved conversation, for use in menus */
export function conversationActions({ id, title, tainted }: Conversation): (MenuItem | false)[] {
	return [
		{
			icon: pen,
			text: text('generic.rename'),
			async action() {
				const changed = (await promptText(text('generic.rename'), title, text('ai.save')))?.trim();
				if (changed && changed != title) await updateConversation(sync, id, { title: changed.slice(0, 200) });
			},
		},
		!tainted && {
			icon: eyeSlash,
			text: text('ai.exclude_memory'),
			async action() {
				await updateConversation(sync, id, { tainted: true });
				toast(text('ai.toast_excluded'));
			},
		},
		{
			icon: trash,
			text: text('generic.delete'),
			danger: true,
			async action() {
				if (!(await confirmAction(text('ai.mobile.delete_confirm'), text('generic.delete')))) return;
				await removeConversation(id);
				toast(text('ai.toast_deleted'));
			},
		},
	];
}
