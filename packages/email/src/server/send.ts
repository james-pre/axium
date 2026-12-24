import type { User } from '@axium/core';
import { getConfig } from '@axium/core/plugins';
import { config, hostname } from '@axium/server/config';
import { database, type Schema } from '@axium/server/database';
import { PermanentDeliveryError, sendMail } from '@axium/server/email';
import * as jobs from '@axium/server/jobs';
import { error, isResponseError, withError } from '@axium/server/requests';
import * as io from 'ioium/node';
import { sql, type Kysely } from 'kysely';
import { Readable } from 'node:stream';
import { encodeUTF8, pick } from 'utilium';
import * as z from 'zod';
import { draftText, makeSnippet, type Email, type EmailInit, type Mailbox } from '../common.js';
import { readAttachment } from './attachments.js';
import { composeBody } from './compose.js';
import { deliveryOptions } from './filters.js';
import {
	addressFor,
	addressOwner,
	copyAttachments,
	deliver,
	getEmail,
	notifyReceived,
	parseLocalAddress,
	recipientsOf,
	threadFor,
	type MessageData,
} from './mailbox.js';
import { isMailboxFull } from './smtp.js';

type Sender = Pick<User, 'id' | 'name' | 'username' | 'isAdmin'>;

/** Whether a user may send as an address: their own, or for admins, any at this server that nobody has */
async function canSendAs(user: Pick<Sender, 'id' | 'isAdmin'>, address: string): Promise<boolean> {
	if (!parseLocalAddress(address)) return false;
	const owner = await addressOwner(address);
	return owner ? owner == user.id : user.isAdmin;
}

async function senderMailbox(sender: Sender, address?: string | null): Promise<Mailbox> {
	if (!address) return { name: sender.name, address: addressFor(sender) };
	if (!(await canSendAs(sender, address))) error(403, `You can't send messages as ${address}`);
	return { name: sender.name, address: address.toLowerCase() };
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
	const columns = composedColumns(data, init);

	if (!init.draftId) {
		const { id } = await db
			.insertInto('emails')
			.values({ id: init.id, ...columns, userId, folder, read: true, threadId: await threadFor(db, userId, data) })
			.returning('id')
			.executeTakeFirstOrThrow();
		return id;
	}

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

	const data: MessageData = {
		...pick(init, 'inReplyTo', 'to', 'cc', 'bcc', 'subject'),
		messageId: `<${crypto.randomUUID()}@${hostname()}>`,
		references: await referencesFor(sender.id, init.inReplyTo),
		from: await senderMailbox(sender, init.from),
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

	const localRecipients = new Map<string, string>();
	const externalRecipients: string[] = [];

	for (const address of recipients) {
		if (!parseLocalAddress(address)) {
			externalRecipients.push(address);
			continue;
		}
		const userIds = await recipientsOf(address);
		if (!userIds.length) error(400, `There is no mailbox for ${address}`);
		for (const userId of userIds) if (!localRecipients.has(userId)) localRecipients.set(userId, address);
	}

	if (externalRecipients.length && !config.email.enabled) error(400, 'This server does not send messages to other servers');

	const { text, html, shown } = await composeBody(sender.id, init);

	const { attachmentsSize, attachmentCount } = await database
		.selectFrom('email_attachments')
		.select(eb => [eb.fn.sum('size').as('attachmentsSize'), eb.fn.countAll().filterWhere('inline', '=', false).as('attachmentCount')])
		.where('emailId', '=', init.draftId ?? null)
		.executeTakeFirstOrThrow();

	const data: MessageData = {
		...pick(init, 'inReplyTo', 'to', 'cc', 'bcc', 'subject'),
		messageId: `<${crypto.randomUUID()}@${hostname()}>`,
		references: await referencesFor(sender.id, init.inReplyTo),
		from: await senderMailbox(sender, init.from),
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
				const received = { ...data, bcc: [], deliveredTo };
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

		for (const recipient of externalRecipients) {
			await deliveries.enqueue({ emailId: sentId, recipient }, { key: `${sentId}:${recipient}`, userId: sender.id, transaction: tx });
		}

		return { sentId, receivedIds };
	});

	for (const id of receivedIds) {
		void notifyReceived(id).catch(e => io.warn('email: could not notify about a message:', io.errorText(e)));
	}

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
	if (id) await notifyReceived(id);
}

function toHeader({ name, address }: Mailbox) {
	return { name: name ?? '', address };
}

async function deliverExternally(emailId: string, recipient: string): Promise<void> {
	const email = await database.selectFrom('emails').selectAll().where('id', '=', emailId).executeTakeFirst();
	if (!email) return;

	const sender = await database.selectFrom('users').select(['id', 'isAdmin']).where('id', '=', email.userId).executeTakeFirstOrThrow();
	if (!(await canSendAs(sender, email.from.address)))
		throw new PermanentDeliveryError(`You can no longer send messages as ${email.from.address}`);

	const attachments = await database
		.selectFrom('email_attachments')
		.select(['id', 'filename', 'contentType', 'contentId', 'inline', 'size'])
		.where('emailId', '=', emailId)
		.execute();

	await sendMail(recipient, () => ({
		...pick(email, 'subject', 'date', 'messageId', 'references'),
		inReplyTo: email.inReplyTo ?? undefined,
		envelope: { from: email.from.address, to: [recipient] },
		from: toHeader(email.from),
		to: email.to.map(toHeader),
		cc: email.cc.map(toHeader),
		text: email.text ?? '',
		html: email.html ? `<div style="font-family: Arial, Helvetica, sans-serif">${email.html}</div>` : undefined,
		attachments: attachments.map(({ id, filename, contentType, contentId, inline, size }) => ({
			filename,
			contentType,
			cid: contentId ?? undefined,
			contentDisposition: inline ? 'inline' : 'attachment',
			content: Readable.from(readAttachment(id, size), { objectMode: false }),
		})),
	}));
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

/** Throws if any of the messages are still being delivered to other servers */
export async function requireDelivered(ids: string[]): Promise<void> {
	const pending = await database
		.selectFrom('jobs')
		.select('id')
		.where('kind', '=', deliveries.name)
		.where('state', '!=', 'failed')
		.where(sql<string>`input->>'emailId'`, 'in', ids)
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
