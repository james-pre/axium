import { fetchAPI, text } from '@axium/client';
import { origin } from '@axium/client/requests';
import type { User } from '@axium/core';
import { emptyDocument, type RichTextDocument } from '@axium/rich-text';
import { addressesOf, findAccount, type Owner } from './accounts.js';
import { Mailbox, type Attachment, type Email, type EmailInit, type Quote } from '../common.js';

/** A message being written */
export interface Composition {
	/** Not set until it is saved for the first time */
	draftId: string | null;
	from: string;
	to: Mailbox[];
	cc: Mailbox[];
	bcc: Mailbox[];
	subject: string;
	content: RichTextDocument;
	quote: Quote | null;
	inReplyTo: string | null;
	attachments: Attachment[];
	/** A message whose attachments are copied when it is first saved */
	attachmentsFrom: string | null;
}

export type Author = Pick<User, 'id' | 'username' | 'isAdmin'> & Owner;

export function mailDomain(): string {
	return new URL(origin).hostname;
}

export function ownAddress(user: Pick<User, 'username'>): string {
	return `${user.username}@${mailDomain()}`;
}

/** Whether an address belongs to a user, including with a `+tag` */
export function isOwnAddress(user: Owner, address: string): boolean {
	const plain = address.toLowerCase().replace(/\+[^@]*(?=@)/, '');
	return plain == ownAddress(user).toLowerCase() || !!user.accounts?.some(account => addressesOf(account).includes(plain));
}

/** Addresses that a user can choose to send messages from */
export function sendingAddresses(user: Owner): string[] {
	const accounts = user.accounts?.filter(({ outgoing }) => outgoing) ?? [];
	return [ownAddress(user), ...accounts.flatMap(addressesOf)];
}

export function mailboxText({ name, address }: Mailbox): string {
	return name ? `${name} <${address}>` : address;
}

/** Parse an address like `Jane <jane@example.com>` or `jane@example.com` */
export function parseMailbox(input: string): { name: string | null; address: string } {
	const [, name, address] = /^(?:"?([^"<]*)"?\s*)?<([^<>]+)>$/.exec(input.trim()) ?? [];
	return address ? { name: name?.trim() || null, address: address.trim() } : { name: null, address: input.trim() };
}

/** Parse addresses separated by commas or semicolons, throwing if one isn't valid */
export function parseMailboxes(input: string): Mailbox[] {
	const parts = input.split(/[,;](?=(?:[^"]*"[^"]*")*[^"]*$)/).filter(part => part.trim());
	return parts.map(part => {
		const { success, data } = Mailbox.safeParse(parseMailbox(part));
		if (!success) throw new Error(text('AddressChips.invalid', { address: part.trim() }));
		return data;
	});
}

/** Whether an address is already in a list */
export function includesAddress(mailboxes: Mailbox[], address: string): boolean {
	return mailboxes.some(mailbox => mailbox.address.toLowerCase() == address.toLowerCase());
}

/** Plain text as composed content */
export function textDocument(text: string): RichTextDocument {
	return {
		type: 'doc',
		content: text.split('\n').map(line => ({ type: 'paragraph', content: line ? [{ type: 'text', text: line }] : [] })),
	};
}

function withSignature(signature?: RichTextDocument | null): RichTextDocument {
	return signature ? { type: 'doc', content: [{ type: 'paragraph' }, ...signature.content] } : emptyDocument();
}

/** @param accountId The external account that the message is sent from if possible */
export function newMessage(user: Author, signature?: RichTextDocument | null, accountId?: string | null): Composition {
	const account = findAccount(user, accountId);
	return {
		draftId: null,
		from: account?.outgoing ? account.address : ownAddress(user),
		to: [],
		cc: [],
		bcc: [],
		subject: '',
		content: withSignature(signature),
		quote: null,
		inReplyTo: null,
		attachments: [],
		attachmentsFrom: null,
	};
}

/** The address a reply is sent from, which is the one that received the message if the user can send as it */
function replyFrom(user: Author, email: Email): string {
	const account = findAccount(user, email.accountId);
	if (account?.outgoing) {
		const own = [email.deliveredTo, email.from.address].map(address => address?.toLowerCase());
		return addressesOf(account).find(address => own.includes(address)) ?? account.address;
	}
	if (account) return ownAddress(user);

	const address = isOwnAddress(user, email.from.address) || !email.deliveredTo ? null : email.deliveredTo;
	return address && (user.isAdmin || isOwnAddress(user, address)) ? address : ownAddress(user);
}

function withPrefix(prefix: string, subject: string): string {
	return subject.toLowerCase().startsWith(prefix.toLowerCase()) ? subject : `${prefix} ${subject}`;
}

export function replyTo(user: Author, email: Email, all: boolean, signature?: RichTextDocument | null): Composition {
	const isOwn = isOwnAddress(user, email.from.address);
	const to = isOwn ? email.to : email.replyTo.length ? email.replyTo : [email.from];

	const included = new Set(to.map(mailbox => mailbox.address.toLowerCase()));
	const others = [...(isOwn ? [] : email.to), ...email.cc].filter(({ address }) => {
		const normalized = address.toLowerCase();
		if (included.has(normalized) || normalized == email.deliveredTo?.toLowerCase() || isOwnAddress(user, address)) return false;
		included.add(normalized);
		return true;
	});

	return {
		...newMessage(user, signature),
		from: replyFrom(user, email),
		to: [...to],
		cc: all ? others : [],
		subject: withPrefix('Re:', email.subject),
		inReplyTo: email.messageId,
		quote: {
			emailId: email.id,
			kind: 'reply',
			introduction: text('email.quote.reply', { date: email.date.toLocaleString(), name: mailboxText(email.from) }),
		},
	};
}

export function forward(user: Author, email: Email, signature?: RichTextDocument | null): Composition {
	return {
		...newMessage(user, signature),
		from: replyFrom(user, email),
		subject: withPrefix('Fwd:', email.subject),
		attachmentsFrom: email.attachments.some(attachment => !attachment.inline) ? email.id : null,
		quote: {
			emailId: email.id,
			kind: 'forward',
			introduction: [
				`---------- ${text('email.quote.forward')} ----------`,
				`${text('email.quote.from')}: ${mailboxText(email.from)}`,
				`${text('email.quote.date')}: ${email.date.toLocaleString()}`,
				`${text('email.quote.subject')}: ${email.subject}`,
				`${text('email.quote.to')}: ${email.to.map(mailboxText).join(', ')}`,
			].join('\n'),
		},
	};
}

/** Continue writing a draft */
export function fromDraft(user: Author, draft: Email): Composition {
	return {
		draftId: draft.id,
		from: draft.from.address || ownAddress(user),
		to: draft.to,
		cc: draft.cc,
		bcc: draft.bcc,
		subject: draft.subject,
		content: draft.content ?? textDocument(draft.text ?? ''),
		quote: draft.quote ?? null,
		inReplyTo: draft.inReplyTo ?? null,
		attachments: draft.attachments,
		attachmentsFrom: null,
	};
}

/** Whether there is anything worth saving as a draft */
export function isEmpty(composition: Composition, signature?: RichTextDocument | null): boolean {
	const { draftId, to, cc, bcc, subject, content, quote, attachments } = composition;
	if (draftId || to.length || cc.length || bcc.length || subject || quote || attachments.length) return false;
	return JSON.stringify(content) == JSON.stringify(withSignature(signature));
}

export function toInit(composition: Composition): EmailInit {
	const { attachments: _, ...init } = composition;
	return { ...init, isDraft: false };
}

export async function saveDraft(userId: string, composition: Composition): Promise<Email> {
	return await fetchAPI('PUT', 'users/:id/email', { ...toInit(composition), isDraft: true }, userId);
}

export async function send(userId: string, composition: Composition): Promise<Email> {
	return await fetchAPI('PUT', 'users/:id/email', toInit(composition), userId);
}
