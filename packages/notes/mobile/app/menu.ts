import { prefix } from '@axium/client/requests';
import type { AccountInfo } from '@axium/mobile/account';
import download from '@axium/mobile/icons/download';
import hashtag from '@axium/mobile/icons/hashtag';
import linkHorizontal from '@axium/mobile/icons/link-horizontal';
import thumbtack from '@axium/mobile/icons/thumbtack';
import thumbtackSlash from '@axium/mobile/icons/thumbtack-slash';
import trash from '@axium/mobile/icons/trash';
import { copyText, shareText, showMenu, toast } from '@axium/mobile/ui';
import { deleteNote, updateNote } from '@axium/notes/client/sync';
import type { Note } from '@axium/notes/common';
import { text } from '@james-pre/locales';
import { sync } from './store.svelte';

/** The actions the web app offers in a note's menu, in a sheet at the bottom of the screen */
export function noteMenu(note: Note, account: AccountInfo): Promise<void> {
	return showMenu(
		{ header: note.title || text('notes.title_placeholder') },
		{
			icon: note.pinned ? thumbtackSlash : thumbtack,
			text: text(note.pinned ? 'notes.unpin' : 'notes.pin'),
			action: () => updateNote(sync, note.id, { pinned: !note.pinned }),
		},
		{
			icon: download,
			text: text('notes.download'),
			action: () => shareText(note.content ?? '', note.title || text('notes.title_placeholder')),
		},
		{ icon: linkHorizontal, text: text('notes.copy_link'), action: () => copyText(new URL(`/notes/${note.id}`, prefix).href) },
		account.preferences.debug && { icon: hashtag, text: text('notes.copy_id'), action: () => copyText(note.id) },
		{
			icon: trash,
			text: text('generic.delete'),
			danger: true,
			action: async () => {
				await deleteNote(sync, note.id);
				toast(text('notes.toast_deleted'));
			},
		}
	);
}
