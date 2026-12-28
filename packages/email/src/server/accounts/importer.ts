import { database } from '@axium/server/database';
import type { FetchMessageObject } from 'imapflow';
import ByteSize from '@james-pre/byte-size';
import { sql } from 'kysely';
import { createHash } from 'node:crypto';
import { deliveryOptions } from '../filters.js';
import { addAttachment, deliver, messageStored, type DeliverOptions } from '../mailbox.js';
import { limited, parseMessage, type ReceivedMessage } from '../receive.js';
import type { Mailbox } from './mailboxes.js';
import { addLocation, addRemote, applyRemote, placementOf, type Flags, type NewRemote } from './state.js';

/** Messages that arrived longer ago than this aren't announced, even if they are new in the inbox */
const longestDelay = Temporal.Duration.from({ hours: 48 });

/** What is needed to tell whether a message on the other server is already here */
export const metadataQuery = {
	uid: true,
	flags: true,
	size: true,
	internalDate: true,
	headers: ['message-id', 'date', 'from', 'subject'],
};

export interface Metadata extends NewRemote {
	received: Date;
	size: ByteSize;
}

export function flagsOf({ flags }: FetchMessageObject): Flags {
	return { read: flags?.has('\\Seen') ?? false, starred: flags?.has('\\Flagged') ?? false };
}

export function toMetadata(message: FetchMessageObject): Metadata {
	const { uid, size = 0, headers, internalDate } = message;
	const text = headers?.toString('latin1') ?? '';
	const now = new Date();
	const received = new Date(internalDate ?? now);

	return {
		uid,
		size: ByteSize.from(size),
		received: received.getTime() > 0 && received < now ? received : now,
		digest: new Uint8Array(createHash('sha256').update(`${size}\n${text.trim()}`, 'latin1').digest()),
		messageId: /^message-id:\s*(<[^<>\s]{1,996}>)/im.exec(text)?.[1] ?? null,
		...flagsOf(message),
	};
}

export interface ImportAccount {
	id: string;
	userId: string;
	address: string;
	aliases: string[];
}

/** Notes which messages in a mailbox are already here, returning the others. */
export async function attachKnown(mailbox: Mailbox, messages: Metadata[]): Promise<Metadata[]> {
	if (!messages.length) return [];

	const remotes = await database
		.selectFrom('email_remotes')
		.select(['id', 'digest'])
		.where('accountId', '=', mailbox.accountId)
		.where(
			'digest',
			'in',
			messages.map(({ digest }) => digest)
		)
		.execute();
	const known = new Map(remotes.map(({ id, digest }) => [digest.toHex(), id]));

	const unknown: Metadata[] = [];
	for (const message of messages) {
		const remoteId = known.get(message.digest.toHex());
		if (!remoteId) {
			unknown.push(message);
			continue;
		}
		await attach(mailbox, remoteId, message);
	}
	return unknown;
}

/** Notes that a message which is already here is in a mailbox. */
async function attach(mailbox: Mailbox, remoteId: string, { uid, read, starred }: Metadata): Promise<void> {
	const others = await database.selectFrom('email_locations').select('uid').where('remoteId', '=', remoteId).execute();
	await addLocation(database, remoteId, mailbox.id, uid, { read, starred });
	// Copies can have different flags, but a message that is only here now was moved
	await applyRemote(remoteId, { flags: others.length ? {} : { read, starred }, isMoved: true });
}

/** Connects a message with one that is here but not known to be on the other server, such as one that was sent from here. */
async function adopt(mailbox: Mailbox, message: Metadata, { data }: ReceivedMessage): Promise<boolean> {
	const { accountId } = mailbox;

	const moved = await database
		.selectFrom('email_remotes')
		.select('id')
		.where('accountId', '=', accountId)
		.where('messageId', '=', data.messageId)
		.where('missingSince', 'is not', null)
		.executeTakeFirst();
	if (moved) {
		await database.updateTable('email_remotes').set({ digest: message.digest }).where('id', '=', moved.id).execute();
		await attach(mailbox, moved.id, message);
		return true;
	}

	const unlinked = database
		.selectFrom('emails')
		.select('id')
		.where('accountId', '=', accountId)
		.where(eb =>
			eb.not(eb.exists(eb.selectFrom('email_remotes').select('email_remotes.id').whereRef('email_remotes.emailId', '=', 'emails.id')))
		);

	let sent = await unlinked.where('messageId', '=', data.messageId).executeTakeFirst();

	// Some servers change the ID of messages that they send
	if (!sent && mailbox.role == 'sent')
		sent = await unlinked
			.where('folder', '=', 'sent')
			.where('subject', '=', data.subject)
			.where(
				sql<boolean>`received BETWEEN ${data.date}::timestamptz - interval '1 minute' AND ${data.date}::timestamptz + interval '1 minute'`
			)
			.where(sql<boolean>`date_trunc('second', date) = date_trunc('second', ${data.date}::timestamptz)`)
			.executeTakeFirst();
	if (!sent) return false;

	await database.transaction().execute(async tx => {
		await tx
			.updateTable('emails')
			.set({ messageId: data.messageId })
			.where('id', '=', sent.id)
			.where('messageId', '!=', data.messageId)
			.execute();
		await addRemote(tx, sent.id, mailbox, message);
	});
	return true;
}

function deliveredTo({ address, aliases }: ImportAccount, { to, cc }: ReceivedMessage['data']): string {
	const own = [address, ...aliases];
	return [...to, ...cc].map(mailbox => mailbox.address.toLowerCase()).find(recipient => own.includes(recipient)) ?? address;
}

/**
 * Stores a message from the other server.
 * @param content The start of the message if it is too large
 * @returns whether filters may have changed the message, since it is new
 */
export async function importMessage(
	account: ImportAccount,
	mailbox: Mailbox,
	message: Metadata,
	content: Uint8Array<ArrayBuffer>
): Promise<boolean> {
	return await limited(async () => {
		const parsed = await parseMessage(content);
		const { data } = parsed;
		const attachments = content.byteLength < message.size.bytes ? [] : parsed.attachments;

		if (await adopt(mailbox, message, parsed)) return false;

		data.size = Number(message.size);
		data.received = message.received;
		data.accountId = account.id;
		if (mailbox.role != 'sent' && mailbox.role != 'drafts') {
			data.bcc = [];
			data.deliveredTo = deliveredTo(account, data);
		}

		const isRecent = message.received.toTemporalInstant().until(Temporal.Now.instant()).total('hours') < longestDelay.total('hours');
		const isNew = mailbox.role == 'inbox' && mailbox.firstNew != null && BigInt(message.uid) >= mailbox.firstNew && isRecent;

		const { read, starred } = message;
		let options: DeliverOptions = { ...placementOf([mailbox]), read, starred, isHistory: true };

		if (isNew) {
			const hasAttachment = attachments.some(({ inline }) => !inline);
			const filtered = await deliveryOptions(account.userId, data, hasAttachment, false);
			options = { ...filtered, read: read || filtered.read, starred: starred || filtered.starred };
		}

		const emailId = await database.transaction().execute(async tx => {
			const id = (await deliver(tx, account.userId, data, options))!;
			for (const attachment of attachments) await addAttachment(tx, id, attachment);
			await addRemote(tx, id, mailbox, message);
			return id;
		});

		await messageStored(emailId, { isNew });
		return isNew;
	});
}
