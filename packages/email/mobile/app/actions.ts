import {
	commonMoves,
	countEmails,
	inMailbox,
	isDeletedForever,
	isUnread,
	labelPrefix,
	saveToFiles,
	separateAccounts,
	viewCount,
	viewIcons,
	withOlder,
	type BulkChanges,
	type NamedView,
} from '@axium/email/client';
import { deleteForever } from '@axium/email/client/sync';
import type { Attachment, Email, EmailFolder } from '@axium/email/common';
import { openFile, saveToDownloads, shareFile } from '@axium/mobile/files';
import type { IconData } from '@axium/mobile/icons';
import arrowUpRight from '@axium/mobile/icons/arrow-up-right-from-square';
import at from '@axium/mobile/icons/at';
import boxArchive from '@axium/mobile/icons/box-archive';
import download from '@axium/mobile/icons/download';
import envelope from '@axium/mobile/icons/envelope';
import envelopeOpen from '@axium/mobile/icons/envelope-open';
import envelopesBulk from '@axium/mobile/icons/envelopes-bulk';
import fileLines from '@axium/mobile/icons/file-lines';
import floppyDisk from '@axium/mobile/icons/floppy-disk';
import gear from '@axium/mobile/icons/gear';
import inbox from '@axium/mobile/icons/inbox';
import paperPlane from '@axium/mobile/icons/paper-plane';
import regularStar from '@axium/mobile/icons/regular/star';
import shareNodes from '@axium/mobile/icons/share-nodes';
import star from '@axium/mobile/icons/star';
import tag from '@axium/mobile/icons/tag';
import trash from '@axium/mobile/icons/trash';
import triangleExclamation from '@axium/mobile/icons/triangle-exclamation';
import { confirmAction, showMenu, toast, type MenuItem } from '@axium/mobile/ui';
import { text } from '@james-pre/locales';
import { loadAttachment } from './contents';
import { older } from './older.svelte';
import { navigation, openScreen } from './screens.svelte';
import { changeMessages, removeMessages, store, sync } from './store.svelte';

const icons: Record<(typeof viewIcons)[NamedView], IconData> = {
	inbox,
	star,
	'paper-plane': paperPlane,
	'file-lines': fileLines,
	'box-archive': boxArchive,
	'triangle-exclamation': triangleExclamation,
	trash,
};

export function moveIcon(name: string): IconData {
	return icons[name as keyof typeof icons];
}

/** The name of what is listed */
export function viewName(view: string): string {
	if (!view.startsWith(labelPrefix)) return text(`email.${view as NamedView}`);
	return store.settings.labels.find(({ id }) => labelPrefix + id == view)?.name ?? text('email.labels');
}

/** Lets the user pick a folder or label to list, or open the settings. */
export function chooseView(): Promise<void> {
	const { labels } = store.settings;
	const separate = separateAccounts(store.user);
	const counts = countEmails(inMailbox(store.mailbox.emails, store.user, navigation.account));

	return showMenu(
		...(separate.length ? [undefined, ...separate] : []).map(mailbox => ({
			icon: mailbox ? at : envelopesBulk,
			text: mailbox?.name ?? text('email.accounts.server_mailbox'),
			selected: navigation.account == (mailbox?.id ?? null),
			action() {
				navigation.account = mailbox?.id ?? null;
				navigation.view = 'inbox';
			},
		})),
		!!separate.length && { header: text('email.folders') },
		...(Object.keys(viewIcons) as NamedView[]).map(view => {
			const count = viewCount(view, counts);
			return {
				icon: icons[viewIcons[view]],
				text: count ? `${viewName(view)} (${count})` : viewName(view),
				selected: navigation.view == view,
				action: () => (navigation.view = view),
			};
		}),
		!!labels.length && { header: text('email.labels') },
		...labels.map(({ id, name }) => ({
			icon: tag,
			text: name,
			selected: navigation.view == labelPrefix + id,
			action: () => (navigation.view = `${labelPrefix}${id}`),
		})),
		{ icon: gear, text: text('email.settings.$title'), action: () => openScreen({ kind: 'settings' }) }
	);
}

/** Lets the user add a label to messages, or remove it when all of them have it. */
export function chooseLabel(emails: Email[], change: (changes: BulkChanges) => unknown): Promise<void> {
	return showMenu(
		{ header: text(store.settings.labels.length ? 'email.labels' : 'email.no_labels') },
		...store.settings.labels.map(({ id, name }) => {
			const selected = emails.every(email => email.labels.includes(id));
			return { icon: tag, text: name, selected, action: () => change(selected ? { removeLabels: [id] } : { addLabels: [id] }) };
		}),
		{ icon: gear, text: text('email.edit_labels'), action: () => openScreen({ kind: 'settings' }) }
	);
}

export async function removeWithConfirmation(emails: Email[]): Promise<boolean> {
	if (emails.some(({ folder }) => isDeletedForever(folder))) {
		const message = text('email.delete_confirm', { count: emails.length });
		if (!(await confirmAction(message, text('email.delete_forever')))) return false;
	}
	await removeMessages(emails);
	toast(text('email.toast_deleted'));
	return true;
}

/** Deletes everything in a folder that is on the device, so nothing is deleted that the user hasn't seen. */
export async function emptyFolder(folder: EmailFolder): Promise<void> {
	if (!(await confirmAction(text('email.empty_confirm', { folder: viewName(folder) }), text('email.delete_forever')))) return;
	const shown = inMailbox(withOlder(store.mailbox.emails, older.emails), store.user, navigation.account);
	const ids = shown.filter(email => email.folder == folder).map(({ id }) => id);
	older.remove(ids);
	await deleteForever(sync, store.user.id, ids);
	toast(text('email.toast_deleted'));
}

/**
 * What can be done with messages, which are listed ones or the ones in a conversation.
 * @param ondone Runs once the messages are no longer where they were, or were marked as unread
 */
export function messageActions(emails: Email[], ids: string[], ondone: () => void): MenuItem[] {
	const change = (changes: BulkChanges) => changeMessages(ids, changes);
	const unread = emails.some(isUnread);
	const unstarred = emails.some(({ starred }) => !starred);

	return [
		{
			icon: unread ? envelopeOpen : envelope,
			text: text(unread ? 'email.mark_read' : 'email.mark_unread'),
			async action() {
				await change({ read: unread });
				ondone();
			},
		},
		{
			icon: unstarred ? star : regularStar,
			text: text(unstarred ? 'email.star' : 'email.unstar'),
			action: () => change({ starred: unstarred }),
		},
		{ icon: tag, text: text('email.labels'), action: () => chooseLabel(emails, change) },
		...commonMoves(store.user, emails).map(({ folder, icon, text }) => ({
			icon: moveIcon(icon),
			text,
			async action() {
				await change({ folder });
				ondone();
			},
		})),
	];
}

async function saveAttachment(attachment: Attachment): Promise<void> {
	await saveToDownloads(await loadAttachment(attachment), attachment.filename, attachment.contentType);
}

/** Opens an attachment in another app. */
export async function openAttachment(attachment: Attachment): Promise<void> {
	openFile(await loadAttachment(attachment), attachment.contentType);
}

export function attachmentMenu(attachment: Attachment): Promise<void> {
	return showMenu(
		{ header: attachment.filename },
		{ icon: arrowUpRight, text: text('mobile.preview.open_with'), action: () => openAttachment(attachment) },
		{ icon: download, text: text('email.download'), action: () => saveAttachment(attachment) },
		store.hasFiles && {
			icon: floppyDisk,
			text: text('email.save_to_files'),
			async action() {
				await saveToFiles(attachment);
				toast(text('email.toast_saved_to_files'));
			},
		},
		{
			icon: shareNodes,
			text: text('email.mobile.share'),
			action: async () => shareFile(await loadAttachment(attachment), attachment.contentType),
		}
	);
}
