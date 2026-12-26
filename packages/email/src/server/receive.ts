import { hostname } from '@axium/server/config';
import { database } from '@axium/server/database';
import * as io from 'ioium/node';
import type { DNSResolver } from 'mailauth';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import PostalMime, { type Address as ParsedAddress, type Attachment as ParsedAttachment, type Email as ParsedEmail } from 'postal-mime';
import { decodeUTF8, encodeUTF8 } from 'utilium';
import { Mailbox, type Verification } from '../common.js';
import { deliveryOptions } from './filters.js';
import { textFromHTML } from './html.js';
import {
	addAttachment,
	copyAttachments,
	deliver,
	messageStored,
	recipientsOf,
	type DeliverOptions,
	type IncomingAttachment,
	type MessageData,
} from './mailbox.js';
import { judge, verify, type Envelope } from './verify.js';

/** Longest original headers that are kept, in characters */
const maxHeadersLength = 256_000;

/** Messages that passed through more servers than this are going in circles */
const maxHops = 50;

/** An error with the SMTP response that is sent for it */
export class SMTPError extends Error {
	constructor(
		public readonly responseCode: number,
		message: string
	) {
		super(message);
	}
}

/** Text that Postgres can store, which excludes null characters and unpaired surrogates */
function cleanText(text: string): string {
	return text.replaceAll('\0', '').toWellFormed();
}

/** Header text on a single line, without characters that change how the text around them is shown */
function cleanLine(text: string, maxLength: number): string {
	const line = cleanText(text)
		// eslint-disable-next-line no-control-regex
		.replaceAll(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u2028-\u202e\u2066-\u2069]+/g, ' ')
		.trim();
	return line.slice(0, maxLength).toWellFormed();
}

/** A usable file name, whatever the sender called the file */
export function cleanFilename(name: string | null | undefined): string {
	const base = cleanLine(name ?? '', 10_000)
		.split(/[\\/]/)
		.at(-1)!
		.replaceAll(/[<>:"|?*]/g, '_')
		.replace(/^[\s.]+|[\s.]+$/g, '');

	if (base.length <= 200) return base || 'attachment';
	const extension = /\.[\w-]{1,20}$/.exec(base)?.[0] ?? '';
	return base.slice(0, 200 - extension.length).toWellFormed() + extension;
}

export function cleanContentType(type: string | null | undefined): string {
	const cleaned = type?.trim().toLowerCase() ?? '';
	return cleaned.length <= 255 && /^[\w!#$&^.+-]+\/[\w!#$&^.+-]+$/.test(cleaned) ? cleaned : 'application/octet-stream';
}

/** Convert a parsed address into a valid Mailbox, since senders can use invalid addresses */
function toMailbox(parsed?: ParsedAddress | null): Mailbox | null {
	if (!parsed) return null;
	const name = cleanLine(parsed.name || '', 255) || null;
	const result = Mailbox.safeParse({ name, address: parsed.address });
	if (result.success) return result.data;
	const shown = name ?? cleanLine(parsed.address ?? '', 255);
	return shown ? { name: shown, address: 'unknown@invalid.invalid' } : null;
}

function toMailboxes(parsed?: ParsedAddress[]): Mailbox[] {
	return (parsed ?? [])
		.flatMap(address => address.group ?? [address])
		.slice(0, 1000)
		.map(toMailbox)
		.filter(mailbox => mailbox != null);
}

function messageIds(header?: string): string[] {
	const ids = header?.match(/<[^<>\s]{1,996}>/g) ?? [];
	return ids.length <= 100 ? ids : [...ids.slice(0, 1), ...ids.slice(-99)];
}

/** The date a message says it was sent, unless it is invalid or in the future */
function sentDate(header?: string): Date {
	const now = new Date();
	const date = new Date(header ?? NaN);
	return date.getTime() > 0 && date < now ? date : now;
}

function toAttachment({ filename, mimeType, content, contentId, disposition, related }: ParsedAttachment): IncomingAttachment {
	const id = contentId?.trim().replace(/^<|>$/g, '');
	return {
		filename: cleanFilename(filename),
		contentType: cleanContentType(mimeType),
		contentId: id ? cleanLine(id, 998) : null,
		inline: !!id && !!related && disposition != 'attachment',
		content: typeof content == 'string' ? encodeUTF8(content) : new Uint8Array(content),
	};
}

/** Leaves out the unnamed copy of a calendar file that invitations have for mail apps. */
function withoutCalendarCopies(attachments: ParsedAttachment[]): ParsedAttachment[] {
	const textOf = ({ content }: ParsedAttachment) => (typeof content == 'string' ? content : decodeUTF8(new Uint8Array(content))).trim();
	return attachments.filter(
		attachment =>
			attachment.filename ||
			attachment.mimeType != 'text/calendar' ||
			!attachments.some(other => other.filename?.endsWith('.ics') && textOf(other) == textOf(attachment))
	);
}

export interface ReceivedMessage {
	data: MessageData;
	attachments: IncomingAttachment[];
}

function parsedMessage(parsed: ParsedEmail, senderAddress?: string): ReceivedMessage {
	const sender = Mailbox.safeParse({ address: senderAddress });

	const html = parsed.html ? cleanText(parsed.html) : null;
	const text = parsed.text?.trim() ? cleanText(parsed.text).trimEnd() : html && textFromHTML(html);

	const attachments = withoutCalendarCopies(parsed.attachments).map(toAttachment);
	for (const attachment of attachments) attachment.inline &&= !!html?.includes('cid:' + attachment.contentId);

	return {
		data: {
			messageId: messageIds(parsed.messageId)[0] ?? `<${randomUUID()}@${hostname()}>`,
			inReplyTo: messageIds(parsed.inReplyTo)[0] ?? null,
			references: messageIds(parsed.references),
			from: toMailbox(parsed.from) ?? sender.data ?? { name: 'Unknown sender', address: 'unknown@invalid.invalid' },
			to: toMailboxes(parsed.to),
			cc: toMailboxes(parsed.cc),
			bcc: toMailboxes(parsed.bcc),
			replyTo: toMailboxes(parsed.replyTo),
			subject: cleanLine(parsed.subject ?? '', 998),
			text,
			html,
			date: sentDate(parsed.date),
			headers: cleanText(parsed.headerLines.map(({ line }) => line).join('\n')).slice(0, maxHeadersLength),
			size: 0,
		},
		attachments,
	};
}

/** Stands in for a message that can't be parsed, with the whole message attached */
function unreadableMessage(content: Uint8Array<ArrayBuffer>, senderAddress: string | undefined, reason: string): ReceivedMessage {
	return {
		data: {
			messageId: `<${randomUUID()}@${hostname()}>`,
			from: Mailbox.safeParse({ address: senderAddress }).data ?? { name: 'Unknown sender', address: 'unknown@invalid.invalid' },
			to: [],
			cc: [],
			bcc: [],
			subject: 'Message that could not be read',
			text: `A message was received that could not be read. The original is attached.\n\n${reason}`,
			date: new Date(),
			size: 0,
		},
		attachments: [{ filename: 'message.eml', contentType: 'message/rfc822', inline: false, content }],
	};
}

/** @param senderAddress Who sent the message, if it doesn't say so itself */
export async function parseMessage(content: Uint8Array<ArrayBuffer>, senderAddress?: string): Promise<ReceivedMessage> {
	try {
		return parsedMessage(await PostalMime.parse(content), senderAddress);
	} catch (error) {
		io.warn('email: received a message that could not be parsed:', io.errorText(error));
		return unreadableMessage(content, senderAddress, cleanText(io.errorText(error)));
	}
}

async function digest(path: string): Promise<Uint8Array<ArrayBuffer>> {
	const hash = createHash('sha256');
	await pipeline(createReadStream(path), hash);
	return new Uint8Array(hash.digest());
}

/** How many messages are parsed and stored at once, since each is held in memory */
const maxConcurrent = 2;

let active = 0;
const waiting: (() => void)[] = [];

/** Run a task once fewer than {@link maxConcurrent} others are running */
export async function limited<T>(run: () => Promise<T>): Promise<T> {
	if (active >= maxConcurrent) {
		const { promise, resolve } = Promise.withResolvers<void>();
		waiting.push(resolve);
		await promise;
	} else active++;

	try {
		return await run();
	} finally {
		const next = waiting.shift();
		if (next) next();
		else active--;
	}
}

/**
 * Check and store a message for all of its recipients.
 * The message is stored for every recipient once this resolves, and for none of them if it rejects.
 */
export async function receive(path: string, envelope: Envelope, resolver?: DNSResolver): Promise<void> {
	const verification = await verify(path, envelope, resolver);
	const stored = await limited(() => store(path, envelope, verification));

	for (const id of stored) void messageStored(id);
}

/** Store a checked message, returning the IDs of the stored copies */
async function store(path: string, envelope: Envelope, verification: Verification): Promise<string[]> {
	const { data, attachments } = await parseMessage(new Uint8Array(await readFile(path)), envelope.sender);
	data.bcc = [];

	if ((data.headers?.match(/^received:/gim)?.length ?? 0) > maxHops) throw new SMTPError(554, 'Too many hops, this message is looping');

	const verdict = judge(verification, data.from.address);
	if (verdict == 'reject') throw new SMTPError(550, `Refused because of the DMARC policy of ${data.from.address.split('@').at(-1)}`);

	data.verification = verification;
	data.size = (await stat(path)).size;
	data.digest = await digest(path);

	const hasAttachment = attachments.some(({ inline }) => !inline);
	const deliveries = new Map<string, { deliveredTo: string; options: DeliverOptions }>();

	for (const deliveredTo of envelope.recipients) {
		const userIds = await recipientsOf(deliveredTo);
		if (!userIds.length) throw new SMTPError(451, `There is no longer a mailbox for ${deliveredTo}`);

		for (const userId of userIds) {
			if (deliveries.has(userId)) continue;
			const options = await deliveryOptions(userId, { ...data, deliveredTo }, hasAttachment, verdict == 'spam');
			deliveries.set(userId, { deliveredTo, options });
		}
	}

	return await database.transaction().execute(async tx => {
		const ids: string[] = [];
		let first: string | undefined;

		for (const [userId, { deliveredTo, options }] of deliveries) {
			const id = await deliver(tx, userId, { ...data, deliveredTo }, options);
			if (!id) continue;
			ids.push(id);

			if (first) await copyAttachments(tx, first, id);
			else for (const attachment of attachments) await addAttachment(tx, id, attachment);
			first ??= id;
		}

		return ids;
	});
}
