import ByteSize from '@james-pre/byte-size';
import type { User } from '@axium/core';
import { getConfig } from '@axium/core/plugins';
import { hostname } from '@axium/server/config';
import { database, type Schema } from '@axium/server/database';
import { notify } from '@axium/server/notifications';
import { io as socketServer } from '@axium/server/socket';
import * as io from 'ioium/node';
import { sql, type Kysely } from 'kysely';
import type { Attachment, Email, EmailFolder, Mailbox, Verification } from '../common.js';
import { makeSnippet } from '../common.js';
import { contentColumns, summaryColumns, withAttachments } from './db.js';

/** The address of a user on this server */
export function addressFor(user: Pick<User, 'username'>): string {
	return `${user.username}@${hostname()}`;
}

/** Split an address on this server into its mailbox and `+tag`, or `null` if it belongs to another server */
export function parseLocalAddress(address: string): { name: string; tag?: string } | null {
	const [local, domain] = address.toLowerCase().split('@');
	if (domain != hostname()) return null;
	const [name, tag] = local.split(/\+(.*)/s);
	return { name, tag };
}

/** The user with an address on this server, ignoring any `+tag` */
export async function addressOwner(address: string): Promise<string | null> {
	const local = parseLocalAddress(address);
	if (!local) return null;
	const user = await database.selectFrom('users').select('id').where('username', '=', local.name).executeTakeFirst();
	return user?.id ?? null;
}

async function adminIds(username?: string): Promise<string[]> {
	const admins = await database
		.selectFrom('users')
		.select('id')
		.where('isAdmin', '=', true)
		.$if(!!username, qb => qb.where('username', '=', username!))
		.execute();
	return admins.map(admin => admin.id);
}

/** Addresses every mail server is expected to accept */
const requiredAddresses = ['postmaster', 'abuse'];

/** The users who receive messages for an address, which is empty if nobody does */
export async function recipientsOf(address: string): Promise<string[]> {
	const local = parseLocalAddress(address);
	if (!local) return [];

	const owner = await addressOwner(address);
	if (owner) return [owner];

	if (requiredAddresses.includes(local.name)) return await adminIds();

	const { catch_all } = getConfig('@axium/email').inbound;
	return catch_all.enabled ? await adminIds(catch_all.username) : [];
}

/**
 * Find the conversation a message belongs to in a user's mailbox.
 * @param merge Combine conversations that turn out to be the same one, which happens when messages are not stored in order
 */
export async function threadFor(db: Kysely<Schema>, userId: string, message: MessageData, merge: boolean = false): Promise<string> {
	const related = [...new Set([message.inReplyTo, ...(message.references ?? [])])].filter(id => id != null);
	const mentioned = [message.messageId, ...related];

	const threads = await db
		.selectFrom('emails')
		.select('threadId')
		.where('userId', '=', userId)
		.where(eb =>
			eb.or([
				...(related.length ? [eb('messageId', 'in', related)] : []),
				eb('inReplyTo', 'in', mentioned),
				sql<boolean>`${eb.ref('references')} && ${mentioned}::text[]`,
			])
		)
		.groupBy('threadId')
		.orderBy(eb => eb.fn.max('received'), 'desc')
		.execute();

	const [latest, ...others] = threads.map(({ threadId }) => threadId);
	if (merge && others.length)
		await db.updateTable('emails').set({ threadId: latest }).where('userId', '=', userId).where('threadId', 'in', others).execute();

	return latest ?? crypto.randomUUID();
}

export interface MessageData {
	messageId: string;
	inReplyTo?: string | null;
	references?: string[];
	from: Mailbox;
	to: Mailbox[];
	cc: Mailbox[];
	bcc: Mailbox[];
	replyTo?: Mailbox[];
	subject: string;
	text?: string | null;
	html?: string | null;
	date: Date;
	size: number;
	verification?: Verification | null;
	/** The original headers of a received message */
	headers?: string | null;
	/** Identifies the exact message, so receiving it again doesn't store it twice */
	digest?: Uint8Array<ArrayBuffer> | null;
	deliveredTo?: string | null;
	/** Defaults to now */
	received?: Date;
	accountId?: string | null;
}

export interface IncomingAttachment {
	id?: string;
	filename: string;
	contentType: string;
	contentId?: string | null;
	inline: boolean;
	content: Uint8Array<ArrayBuffer>;
}

export interface DeliverOptions {
	folder: EmailFolder;
	read?: boolean;
	starred?: boolean;
	labels?: string[];
	/** Whether the message may be older than others that are already stored */
	isHistory?: boolean;
}

/**
 * Store a message in a user's mailbox.
 * @returns the ID of the message, or `null` if the user already has it
 */
export async function deliver(
	db: Kysely<Schema>,
	userId: string,
	data: MessageData,
	{ folder, read = false, starred = false, labels = [], isHistory }: DeliverOptions
): Promise<string | null> {
	const row = await db
		.insertInto('emails')
		.values({
			...data,
			userId,
			folder,
			read,
			starred,
			labels,
			from: JSON.stringify(data.from),
			to: JSON.stringify(data.to),
			cc: JSON.stringify(data.cc),
			bcc: JSON.stringify(data.bcc),
			replyTo: JSON.stringify(data.replyTo ?? []),
			verification: data.verification ? JSON.stringify(data.verification) : null,
			threadId: await threadFor(db, userId, data, isHistory),
			snippet: makeSnippet(data.text),
		})
		.onConflict(conflict => conflict.columns(['userId', 'digest']).doNothing())
		.returning('id')
		.executeTakeFirst();

	return row?.id ?? null;
}

export async function addAttachment(db: Kysely<Schema>, emailId: string, attachment: IncomingAttachment): Promise<Attachment> {
	const added = await db
		.insertInto('email_attachments')
		.values({ ...attachment, emailId, size: BigInt(attachment.content.byteLength) })
		.returning(['id', 'emailId', 'filename', 'contentType', 'size', 'contentId', 'inline'])
		.executeTakeFirstOrThrow();
	return { ...added, size: ByteSize.from(added.size) };
}

/** Copy attachments between messages without loading their content */
export async function copyAttachments(db: Kysely<Schema>, from: string, to: string, contentIds?: string[]): Promise<void> {
	await db
		.insertInto('email_attachments')
		.columns(['emailId', 'filename', 'contentType', 'size', 'contentId', 'inline', 'content'])
		.expression(eb =>
			eb
				.selectFrom('email_attachments')
				.select([sql<string>`${to}::uuid`.as('emailId'), 'filename', 'contentType', 'size', 'contentId', 'inline', 'content'])
				.where('emailId', '=', from)
				.$if(!!contentIds, qb => qb.where('contentId', 'in', contentIds!))
		)
		.execute();
}

/** Send a message to the devices of its owner again after its attachments changed. */
export async function attachmentsChanged(emailId: string): Promise<void> {
	await database.updateTable('emails').set({ id: emailId }).where('id', '=', emailId).execute();
}

export async function getEmail(id: string, db: Kysely<Schema> = database): Promise<Email> {
	return await db.selectFrom('emails').select(contentColumns).select(withAttachments).where('id', '=', id).executeTakeFirstOrThrow();
}

export interface StoredContext {
	/** Whether the message just arrived, instead of being older than the connection to the mailbox it is from */
	isNew: boolean;
}

export type StoredListener = (id: string, context: StoredContext) => void | Promise<void>;

const storedListeners = new Set<StoredListener>();

/** Runs a function after a received message is stored in a user's mailbox for the first time, wherever it came from. */
export function onStored(listener: StoredListener): void {
	storedListeners.add(listener);
}

/** Tell the owner and the listeners about a received message, once its transaction is committed */
export async function messageStored(id: string, context: StoredContext = { isNew: true }): Promise<void> {
	const listeners: StoredListener[] = [...storedListeners];
	if (context.isNew) listeners.unshift(notifyReceived);

	for (const listener of listeners) {
		try {
			await listener(id, context);
		} catch (error) {
			io.warn('email: could not process a received message:', io.errorText(error));
		}
	}
}

/** Tell the owner of a mailbox about a message they received */
async function notifyReceived(id: string): Promise<void> {
	const email = await database
		.selectFrom('emails')
		.select(summaryColumns)
		.select(withAttachments)
		.where('id', '=', id)
		.executeTakeFirst();
	if (!email) return;

	const account = await database
		.selectFrom('email_external_accounts')
		.select('separate')
		.where('id', '=', email.accountId ?? null)
		.executeTakeFirst();

	socketServer?.to(`user:${email.userId}`).emit('email.received', email);

	if (email.folder != 'inbox' || email.read) return;

	await notify(email.userId, {
		title: email.from.name || email.from.address,
		body: email.subject || email.snippet || undefined,
		url: `/email/inbox/${email.id}${account?.separate ? '?account=' + email.accountId : ''}`,
		tag: 'email:' + email.id,
	});
}
