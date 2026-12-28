import { fetchAPI, text } from '@axium/client';
import type { IconName } from '@axium/client/icons';
import type { Email, EmailFolder } from '../common.js';
import type { Owner } from './accounts.js';
import { isOwnAddress } from './compose.js';

export interface MoveAction {
	folder: EmailFolder;
	icon: IconName;
	text: string;
}

/** Where a message goes when it is taken out of trash, spam or the archive */
function originalFolder(user: Owner, email: Email): 'sent' | 'inbox' {
	return !email.deliveredTo && isOwnAddress(user, email.from.address) ? 'sent' : 'inbox';
}

/** The folders that messages can be moved to, given the folder they are in */
export function moveActions(user: Owner, email: Email): MoveAction[] {
	const actions: MoveAction[] = [];

	if (email.folder == 'spam') actions.push({ folder: 'inbox', icon: 'inbox', text: text('email.not_spam') });
	if (email.folder == 'trash' || email.folder == 'archive') {
		const folder = originalFolder(user, email);
		actions.push({
			folder,
			icon: folder == 'sent' ? 'paper-plane' : 'inbox',
			text: text(folder == 'sent' ? 'email.move_to_sent' : 'email.move_to_inbox'),
		});
	}
	if (email.folder == 'inbox') {
		actions.push(
			{ folder: 'archive', icon: 'box-archive', text: text('email.archive') },
			{ folder: 'spam', icon: 'triangle-exclamation', text: text('email.mark_spam') }
		);
	}

	return actions;
}

/** Moves that are possible for every one of some messages */
export function commonMoves(user: Owner, emails: Email[]): MoveAction[] {
	const [first, ...rest] = emails.map(email => moveActions(user, email));
	return first?.filter(({ folder }) => rest.every(actions => actions.some(action => action.folder == folder))) ?? [];
}

/** Whether any message in a listed conversation is unread */
export function isUnread({ conversation, read }: Email): boolean {
	return conversation ? conversation.unread > 0 : !read;
}

/** Whether deleting a message removes it instead of moving it to trash */
export function isDeletedForever(folder: EmailFolder): boolean {
	return folder == 'trash' || folder == 'drafts';
}

/** The IDs that an action on a listed message applies to, which are the whole conversation if it is shown as one */
export function affectedIds(emails: Email[]): string[] {
	return emails.flatMap(email => email.conversation?.ids ?? [email.id]);
}

export interface BulkChanges {
	folder?: EmailFolder;
	read?: boolean;
	starred?: boolean;
	addLabels?: string[];
	removeLabels?: string[];
}

/** A message with some changes, where drafts stay drafts */
export function withChanges(email: Email, { folder, addLabels = [], removeLabels = [], ...flags }: BulkChanges): Email {
	return {
		...email,
		...flags,
		folder: email.folder == 'drafts' ? email.folder : (folder ?? email.folder),
		labels: [...new Set([...email.labels, ...addLabels])].filter(label => !removeLabels.includes(label)),
	};
}

/** Changes messages, resulting in them without their content. */
export async function changeEmails(userId: string, ids: string[], options: BulkChanges): Promise<Email[]> {
	const { addLabels = [], removeLabels = [], ...changes } = options;
	const changed: Email[] = [];
	for (let start = 0; start < ids.length; start += 500) {
		const body = { ids: ids.slice(start, start + 500), changes, addLabels, removeLabels };
		changed.push(...(await fetchAPI('PATCH', 'users/:id/email', body, userId)));
	}
	return changed;
}

/** @param forever Skips trash */
export async function deleteEmails(userId: string, ids: string[], forever: boolean = false): Promise<void> {
	for (let start = 0; start < ids.length; start += 500) {
		await fetchAPI('DELETE', 'users/:id/email', { ids: ids.slice(start, start + 500), forever }, userId);
	}
}

export type VerificationSummary = { level: 'verified' | 'unknown' | 'warning'; text: string };

/** What to tell the user about how the sender of a received message was checked */
export function verificationSummary(email: Email): VerificationSummary | null {
	const { verification } = email;
	if (!verification) return null;
	const domain = email.from.address.split('@').at(-1)!;

	switch (verification.result) {
		case 'pass':
			return { level: 'verified', text: text('email.verification.pass', { domain }) };
		case 'fail':
			return { level: 'warning', text: text('email.verification.fail', { domain }) };
		case 'none':
			return { level: 'unknown', text: text('email.verification.none', { domain }) };
		case 'error':
			return { level: 'unknown', text: text('email.verification.error') };
	}
}
