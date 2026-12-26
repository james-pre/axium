import type { User } from '@axium/core';
import { getConfig } from '@axium/core/plugins';
import { config, hostname } from '@axium/server/config';
import { database, type Schema } from '@axium/server/database';
import { PermanentDeliveryError, sendMail, submitMail, type SendMailOptions } from '@axium/server/email';
import * as jobs from '@axium/server/jobs';
import { error, isResponseError, withError } from '@axium/server/requests';
import * as io from 'ioium/node';
import { sql, type Kysely, type Selectable } from 'kysely';
import { Readable } from 'node:stream';
import { encodeUTF8, pick } from 'utilium';
import * as z from 'zod';
import { draftText, makeSnippet, type Email, type EmailInit, type Mailbox } from '../common.js';
import { submissionServer } from './accounts/connection.js';
import { decrypt } from './accounts/credentials.js';
import { messagesChanged } from './accounts/session.js';
import { deleteRemotes } from './accounts/state.js';
import { readAttachment } from './attachments.js';
import { composeBody } from './compose.js';
import { deliveryOptions } from './filters.js';
import {
	addressFor,
	addressOwner,
	copyAttachments,
	deliver,
	getEmail,
	messageStored,
	parseLocalAddress,
	recipientsOf,
	threadFor,
	type MessageData,
} from './mailbox.js';
import { isMailboxFull } from './smtp.js';

type Sender = Pick<User, 'id' | 'name' | 'username' | 'isAdmin'>;

type Account = Selectable<Schema['email_external_accounts']>;

/** The external account of a user that has an address, which is preferred if messages can be sent from it */
async function accountFor(userId: string, address: string): Promise<Account | undefined> {
	return await database
		.selectFrom('email_external_accounts')
		.selectAll()
		.where('userId', '=', userId)
		.where(sql<boolean>`(lower(address) = ${address.toLowerCase()} OR ${address.toLowerCase()} = ANY(aliases))`)
		.orderBy(sql`outgoing IS NULL`)
		.limit(1)
		.executeTakeFirst();
}

/** Whether a user may send as an address: their own, or for admins, any at this server that nobody has */
async function canSendAs(user: Pick<Sender, 'id' | 'isAdmin'>, address: string): Promise<boolean> {
	if (!parseLocalAddress(address)) return !!(await accountFor(user.id, address))?.outgoing;
	const owner = await addressOwner(address);
	return owner ? owner == user.id : user.isAdmin;
}

/** Every address the user receives messages at, in lower case */
export async function addressesOf(userId: string): Promise<string[]> {
	const user = await database.selectFrom('users').select('username').where('id', '=', userId).executeTakeFirst();
	const accounts = await database
		.selectFrom('email_external_accounts')
		.select(['address', 'aliases'])
		.where('userId', '=', userId)
		.execute();
	const own = user?.username ? [addressFor(user)] : [];
	return [...own, ...accounts.flatMap(({ address, aliases }) => [address, ...aliases])].map(address => address.toLowerCase());
}

/** The address a user sends messages from, which is `preferred` if they are allowed to use it */
export async function sendingAddress(userId: string, preferred?: string | null): Promise<string | null> {
	const user = await database.selectFrom('users').select(['id', 'username', 'isAdmin']).where('id', '=', userId).executeTakeFirst();
	if (!user) return null;
	if (preferred && (await canSendAs(user, preferred))) return preferred.toLowerCase();
	if (user.username && config.email.enabled) return addressFor(user).toLowerCase();

	const account = await database
		.selectFrom('email_external_accounts')
		.select('address')
		.where('userId', '=', userId)
		.where('outgoing', 'is not', null)
		.orderBy('created')
		.limit(1)
		.executeTakeFirst();
	return account?.address ?? null;
}

/** The address that received a message, if the user can send as it */
async function receivingAddress(sender: Sender, messageId?: string | null): Promise<string | null> {
	if (!messageId) return null;
	const replied = await database
		.selectFrom('emails')
		.select('deliveredTo')
		.where('userId', '=', sender.id)
		.where('messageId', '=', messageId)
		.where('deliveredTo', 'is not', null)
		.executeTakeFirst();
	return replied?.deliveredTo && (await canSendAs(sender, replied.deliveredTo)) ? replied.deliveredTo : null;
}

interface Origin {
	mailbox: Mailbox;
	/** The external account that messages from the address are in */
	account?: Account;
}

async function originFor(sender: Sender, init: EmailInit): Promise<Origin> {
	const address = (init.from ?? (await receivingAddress(sender, init.inReplyTo)))?.toLowerCase();
	if (!address) return { mailbox: { name: sender.name, address: addressFor(sender) } };
	if (parseLocalAddress(address)) {
		if (!(await canSendAs(sender, address))) error(403, `You can't send messages as ${address}`);
		return { mailbox: { name: sender.name, address } };
	}

	const account = await accountFor(sender.id, address);
	if (!account || (!account.outgoing && !init.isDraft)) error(403, `You can't send messages as ${address}`);
	return { mailbox: { name: account.name == account.address ? sender.name : account.name, address }, account };
}

function newMessageId({ mailbox, account }: Origin): string {
	return `<${crypto.randomUUID()}@${account ? mailbox.address.split('@').at(-1) : hostname()}>`;
}

async function referencesFor(userId: string, inReplyTo?: string | null): Promise<string[]> {
	if (!inReplyTo) return [];
	const replied = await database
		.selectFrom('emails')
		.select('references')
		.where('userId', '=', userId)
		.where('messageId', '=', inReplyTo)
		.executeTakeFirst();
	return [...(replied?.references ?? []), inReplyTo];
}

/** The stored form of the parts of a message that are the same for drafts and sent messages */
function composedColumns(data: MessageData, init: EmailInit) {
	return {
		...pick(data, 'messageId', 'inReplyTo', 'references', 'subject', 'text', 'html', 'date', 'size'),
		received: data.date,
		from: JSON.stringify(data.from),
		to: JSON.stringify(data.to),
		cc: JSON.stringify(data.cc),
		bcc: JSON.stringify(data.bcc),
		content: init.content ? JSON.stringify(init.content) : null,
		quote: init.quote ? JSON.stringify(init.quote) : null,
		snippet: makeSnippet(draftText(init)),
	};
}

/** Store a composed message, replacing its draft if there is one so that its attachments are kept */
async function store(db: Kysely<Schema>, userId: string, folder: 'drafts' | 'sent', data: MessageData, init: EmailInit): Promise<string> {
	const columns = { ...composedColumns(data, init), accountId: data.accountId ?? null };

	if (!init.draftId) {
		const { id } = await db
			.insertInto('emails')
			.values({ id: init.id, ...columns, userId, folder, read: true, threadId: await threadFor(db, userId, data) })
			.returning('id')
			.executeTakeFirstOrThrow();
		return id;
	}

	const draft = await db
		.selectFrom('emails')
		.select('accountId')
		.where('id', '=', init.draftId)
		.where('userId', '=', userId)
		.where('folder', '=', 'drafts')
		.forUpdate()
		.executeTakeFirst();
	if (draft?.accountId && (folder == 'sent' || draft.accountId != columns.accountId)) await deleteRemotes(db, [init.draftId], true);

	const updated = await db
		.updateTable('emails')
		.set({ ...columns, folder, moved: sql<Date>`now()` })
		.where('id', '=', init.draftId)
		.where('userId', '=', userId)
		.where('folder', '=', 'drafts')
		.returning('id')
		.executeTakeFirst();

	return updated?.id ?? error(409, 'This draft was already sent or deleted');
}

async function saveDraft(sender: Sender, init: EmailInit): Promise<Email> {
	const { attachmentsFrom } = init;
	const origin = await originFor(sender, init);

	const data: MessageData = {
		...pick(init, 'inReplyTo', 'to', 'cc', 'bcc', 'subject'),
		messageId: newMessageId(origin),
		references: await referencesFor(sender.id, init.inReplyTo),
		from: origin.mailbox,
		accountId: origin.account?.id,
		text: draftText(init),
		date: new Date(),
		size: 0,
	};

	const id = await database.transaction().execute(async tx => {
		const id = await store(tx, sender.id, 'drafts', data, init);
		if (!attachmentsFrom || init.draftId) return id;

		const source = await tx
			.selectFrom('emails')
			.select('id')
			.where('id', '=', attachmentsFrom)
			.where('userId', '=', sender.id)
			.executeTakeFirst();
		if (!source) error(404, 'The forwarded message does not exist');

		await copyAttachments(tx, source.id, id);
		await tx.deleteFrom('email_attachments').where('emailId', '=', id).where('inline', '=', true).execute();
		return id;
	});

	await messagesChanged([data.accountId ?? null]);
	return await getEmail(id);
}

/** Store or send a message composed by a user */
export async function save(sender: Sender, init: EmailInit): Promise<Email> {
	try {
		if (init.id && !init.draftId) {
			const existing = await database
				.selectFrom('emails')
				.select('folder')
				.where('id', '=', init.id)
				.where('userId', '=', sender.id)
				.executeTakeFirst();
			if (existing && existing.folder != 'drafts' && !init.isDraft) return await getEmail(init.id);
			if (existing) init = { ...init, draftId: init.id };
		}
		return init.isDraft ? await saveDraft(sender, init) : await send(sender, init);
	} catch (e: any) {
		if (isResponseError(e)) throw e;
		throw withError('Could not save message')(e);
	}
}

/**
 * Send a message composed by a user.
 * The sender's copy, the copies of recipients on this server, and deliveries to other servers are stored together.
 */
async function send(sender: Sender, init: EmailInit): Promise<Email> {
	const recipients = [...new Set([...init.to, ...init.cc, ...init.bcc].map(({ address }) => address.toLowerCase()))];
	if (!recipients.length) error(400, 'The message has no recipients');

	const origin = await originFor(sender, init);
	const { account } = origin;

	const localRecipients = new Map<string, string>();
	const externalRecipients: string[] = [];

	for (const address of recipients) {
		if (account || !parseLocalAddress(address)) {
			externalRecipients.push(address);
			continue;
		}
		const userIds = await recipientsOf(address);
		if (!userIds.length) error(400, `There is no mailbox for ${address}`);
		for (const userId of userIds) if (!localRecipients.has(userId)) localRecipients.set(userId, address);
	}

	if (!account && externalRecipients.length && !config.email.enabled) error(400, 'This server does not send messages to other servers');

	const { text, html, shown } = await composeBody(sender.id, init);

	const { attachmentsSize, attachmentCount } = await database
		.selectFrom('email_attachments')
		.select(eb => [eb.fn.sum('size').as('attachmentsSize'), eb.fn.countAll().filterWhere('inline', '=', false).as('attachmentCount')])
		.where('emailId', '=', init.draftId ?? null)
		.executeTakeFirstOrThrow();

	const data: MessageData = {
		...pick(init, 'inReplyTo', 'to', 'cc', 'bcc', 'subject'),
		messageId: newMessageId(origin),
		references: await referencesFor(sender.id, init.inReplyTo),
		from: origin.mailbox,
		accountId: account?.id,
		text,
		html,
		date: new Date(),
		size: encodeUTF8(text).byteLength + encodeUTF8(html ?? '').byteLength + Number(attachmentsSize ?? 0),
	};

	for (const [userId, address] of localRecipients) {
		if (await isMailboxFull(userId, data.size)) error(507, `The mailbox of ${address} is full`);
	}

	const options = await Promise.all(
		localRecipients
			.entries()
			.map(async ([userId, deliveredTo]) => {
				const received = { ...data, bcc: [], deliveredTo, accountId: null };
				return { userId, received, options: await deliveryOptions(userId, received, Number(attachmentCount) > 0, false) };
			})
			.toArray()
	);

	const { sentId, receivedIds } = await database.transaction().execute(async tx => {
		const sentId = await store(tx, sender.id, 'sent', data, init);

		await tx
			.deleteFrom('email_attachments')
			.where('emailId', '=', sentId)
			.where('inline', '=', true)
			.$if(shown.length > 0, qb => qb.where('contentId', 'not in', shown))
			.execute();
		if (init.quote && shown.length) await copyAttachments(tx, init.quote.emailId, sentId, shown);

		const receivedIds: string[] = [];
		for (const { userId, received, options: deliverOptions } of options) {
			const id = await deliver(tx, userId, received, deliverOptions);
			if (!id) continue;
			await copyAttachments(tx, sentId, id);
			receivedIds.push(id);
		}

		if (account) await submissions.enqueue({ emailId: sentId }, { key: sentId, userId: sender.id, transaction: tx });
		else
			for (const recipient of externalRecipients) {
				await deliveries.enqueue(
					{ emailId: sentId, recipient },
					{ key: `${sentId}:${recipient}`, userId: sender.id, transaction: tx }
				);
			}

		return { sentId, receivedIds };
	});

	for (const id of receivedIds) void messageStored(id);
	await messagesChanged([account?.id ?? null]);

	return await getEmail(sentId);
}

/** Tell the sender of a message that it could not be delivered */
async function bounce(emailId: string, recipient: string, reason: string): Promise<void> {
	const email = await database
		.selectFrom('emails')
		.select(['userId', 'messageId', 'from', 'subject', 'references'])
		.where('id', '=', emailId)
		.executeTakeFirst();
	if (!email) return;

	const id = await deliver(
		database,
		email.userId,
		{
			messageId: `<${crypto.randomUUID()}@${hostname()}>`,
			inReplyTo: email.messageId,
			references: [...email.references, email.messageId],
			from: { name: 'Mail Delivery', address: `postmaster@${hostname()}` },
			to: [email.from],
			cc: [],
			bcc: [],
			subject: 'Delivery failed',
			text: `Your message "${email.subject}" could not be delivered to ${recipient}.\n\nReason: ${reason}`,
			date: new Date(),
			size: 0,
		},
		{ folder: 'inbox' }
	);
	if (id) await messageStored(id);
}

function toHeader({ name, address }: Mailbox) {
	return { name: name ?? '', address };
}

/** The method of an attached calendar message, such as `REQUEST` */
function calendarMethod(contentType: string): string | undefined {
	return /^text\/calendar\s*;(?:.*;)?\s*method="?([\w-]+)/i.exec(contentType)?.[1];
}

type StoredEmail = Selectable<Schema['emails']>;

/** Builds a stored message for a mail transport. The result can be called again for each attempt. */
export async function mailFor(email: StoredEmail): Promise<() => SendMailOptions> {
	const attachments = await database
		.selectFrom('email_attachments')
		.select(['id', 'filename', 'contentType', 'contentId', 'inline', 'size'])
		.where('emailId', '=', email.id)
		.execute();

	const contentOf = ({ id, size }: (typeof attachments)[number]) => Readable.from(readAttachment(id, size), { objectMode: false });

	const calendar = attachments.find(({ contentType }) => calendarMethod(contentType));

	return () => ({
		...pick(email, 'subject', 'date', 'messageId', 'references'),
		inReplyTo: email.inReplyTo ?? undefined,
		from: toHeader(email.from),
		to: email.to.map(toHeader),
		cc: email.cc.map(toHeader),
		text: email.text ?? '',
		html: email.html ? `<div style="font-family: Arial, Helvetica, sans-serif">${email.html}</div>` : undefined,
		icalEvent: calendar && {
			method: calendarMethod(calendar.contentType),
			filename: calendar.filename,
			content: contentOf(calendar),
		},
		attachments: attachments
			.filter(attachment => attachment != calendar)
			.map(attachment => ({
				filename: attachment.filename,
				contentType: attachment.contentType,
				cid: attachment.contentId ?? undefined,
				contentDisposition: attachment.inline ? 'inline' : 'attachment',
				content: contentOf(attachment),
			})),
	});
}

async function deliverExternally(emailId: string, recipient: string): Promise<void> {
	const email = await database.selectFrom('emails').selectAll().where('id', '=', emailId).executeTakeFirst();
	if (!email) return;

	const sender = await database.selectFrom('users').select(['id', 'isAdmin']).where('id', '=', email.userId).executeTakeFirstOrThrow();
	if (!(await canSendAs(sender, email.from.address)))
		throw new PermanentDeliveryError(`You can no longer send messages as ${email.from.address}`);

	const mail = await mailFor(email);
	await sendMail(recipient, () => ({ ...mail(), envelope: { from: email.from.address, to: [recipient] } }));
}

/** Deliveries of sent messages to recipients on other servers, which are retried for about 3 and a half days */
export const deliveries = jobs.define('email.deliver', {
	input: z.object({ emailId: z.uuid(), recipient: z.string() }),
	concurrency: 4,
	attempts: 10,
	backoff: { minutes: 10 },
	async run({ emailId, recipient }) {
		try {
			await deliverExternally(emailId, recipient);
		} catch (e) {
			if (!(e instanceof PermanentDeliveryError)) throw e;
			await bounce(emailId, recipient, e.message);
		}
	},
	async failed({ emailId, recipient }, e) {
		await bounce(emailId, recipient, io.errorText(e));
	},
});

/** The kinds of jobs that send messages, whose input has the ID of the message */
export const sendingKinds = ['email.deliver', 'email.submit'];

/** Sends a message to all of its recipients through the external account it is from. */
async function submit(emailId: string): Promise<void> {
	const email = await database.selectFrom('emails').selectAll().where('id', '=', emailId).executeTakeFirst();
	if (!email) return;

	const account = await accountFor(email.userId, email.from.address);
	if (!account?.outgoing) throw new PermanentDeliveryError(`You can no longer send messages as ${email.from.address}`);

	const { incoming, outgoing = incoming } = decrypt(account.id, account.credentials);
	const recipients = [...new Set([...email.to, ...email.cc, ...email.bcc].map(({ address }) => address.toLowerCase()))];
	const mail = (await mailFor(email))();

	const refused = await submitMail(await submissionServer(account.outgoing, outgoing), {
		...mail,
		envelope: { from: email.from.address, to: recipients },
	});
	for (const recipient of refused) await bounce(emailId, recipient, 'The address was refused');
	await messagesChanged([account.id]);
}

/** Messages that are sent through external accounts, which are retried for about 3 and a half days */
export const submissions = jobs.define('email.submit', {
	input: z.object({ emailId: z.uuid() }),
	concurrency: 4,
	attempts: 10,
	backoff: { minutes: 10 },
	async run({ emailId }) {
		try {
			await submit(emailId);
		} catch (e) {
			if (!(e instanceof PermanentDeliveryError)) throw e;
			await bounceAll(emailId, e.message);
		}
	},
	async failed({ emailId }, e) {
		await bounceAll(emailId, io.errorText(e));
	},
});

async function bounceAll(emailId: string, reason: string): Promise<void> {
	const email = await database.selectFrom('emails').select(['to', 'cc', 'bcc']).where('id', '=', emailId).executeTakeFirst();
	if (!email) return;
	const recipients = [...email.to, ...email.cc, ...email.bcc].map(({ address }) => address);
	await bounce(emailId, recipients.join(', '), reason);
}

/** Throws if any of the messages are still being delivered to other servers */
export async function requireDelivered(ids: string[]): Promise<void> {
	const pending = await database
		.selectFrom('jobs')
		.select('id')
		.where('kind', 'in', sendingKinds)
		.where('state', '!=', 'failed')
		.where(sql<boolean>`input->>'emailId' = ANY(${ids}::text[])`)
		.limit(1)
		.executeTakeFirst();

	if (pending) error(409, 'A message that is still being delivered can not be deleted forever');
}

/** Permanently deletes messages that have been in trash or spam for long enough */
export const expired = jobs.define('email.expired', {
	every: { hours: 1 },
	async run() {
		const { trash_duration } = getConfig('@axium/email');
		if (trash_duration.blank) return;

		const { numDeletedRows } = await database
			.deleteFrom('emails')
			// Other servers have their own rules for this
			.where('accountId', 'is', null)
			.where('folder', 'in', ['trash', 'spam'])
			.where('moved', '<', sql<Date>`now() - ${trash_duration.toString()}::interval`)
			.where(eb =>
				eb.not(
					eb.exists(
						eb
							.selectFrom('jobs')
							.select('jobs.id')
							.where('kind', '=', deliveries.name)
							.where('state', '!=', 'failed')
							.where(sql<boolean>`input->>'emailId' = emails.id::text`)
					)
				)
			)
			.executeTakeFirst();

		if (numDeletedRows) io.info(`email: deleted ${numDeletedRows} messages from trash and spam`);
	},
});
