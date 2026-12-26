import { correspondents, countEmails, inMailbox, isUnread, listEmails, shortDate, viewQuery, type Owner } from '@axium/email/client';
import type { Email, EmailAccount } from '@axium/email/common';
import type { AccountInfo } from '@axium/mobile/account';
import { readJSON, writeJSON } from '@axium/mobile/files';
import { newAction } from '@axium/mobile/intents';
import { launchIntent } from '@axium/mobile/notifications';
import { defineWidget, listViews, updateSoon, type WidgetRow } from '@axium/mobile/widgets';
import { text } from '@james-pre/locales';
import { knownFolders, path } from '@nativescript/core';
import { emailSync } from './sync';

interface SavedAccounts {
	userId: string;
	accounts: EmailAccount[];
}

const savedPath = path.join(knownFolders.documents().path, 'accounts.json');

/** Saves the external accounts, since messages of separate ones aren't in the widget. */
export function saveAccounts(userId: string, accounts: EmailAccount[]): void {
	writeJSON(savedPath, { userId, accounts } satisfies SavedAccounts);
	updateSoon();
}

function ownerOf({ account, userId }: AccountInfo): Owner {
	const saved = readJSON(savedPath) as SavedAccounts | null;
	return { username: account.split('@')[0], accounts: saved?.userId == userId ? saved.accounts : [] };
}

function messageRow(email: Email, owner: Owner): WidgetRow {
	const unread = isUnread(email);
	const count = email.conversation?.count ?? 1;
	const names = correspondents(owner, email);
	return {
		key: email.threadId,
		title: count > 1 ? `${names}  ${count}` : names,
		isBold: unread,
		trailing: shortDate(email.received),
		detail: email.subject || text('email.no_subject'),
		url: '/email/inbox/' + email.id,
	};
}

defineWidget({
	provider: 'app.axium.WidgetProvider',
	sync: emailSync,
	render(widget) {
		const owner = ownerOf(widget.account);
		const emails = inMailbox(emailSync(widget.account).get('emails'), owner);
		const unread = countEmails(emails).inbox;
		return listViews(widget, {
			title: text('email.inbox') + (unread ? `  ${unread}` : ''),
			url: '/email',
			add: { label: text('email.compose'), icon: 'pen', intent: launchIntent('/email').setAction(newAction) },
			rows: listEmails(emails, viewQuery('inbox')).map(email => messageRow(email, owner)),
			empty: text('email.empty_inbox'),
		});
	},
});
