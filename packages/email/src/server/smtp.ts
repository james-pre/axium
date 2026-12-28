import { getConfig } from '@axium/core/plugins';
import { config, hostname } from '@axium/server/config';
import { database } from '@axium/server/database';
import * as io from 'ioium/node';
import { ByteSize, type ByteSizeLike } from '@james-pre/byte-size';
import { randomUUID } from 'node:crypto';
import { createWriteStream, mkdirSync, readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path/posix';
import { pipeline } from 'node:stream/promises';
import { SMTPServer, type SMTPServerDataStream, type SMTPServerOptions, type SMTPServerSession } from 'smtp-server';
import { recipientsOf } from './mailbox.js';
import { receive, SMTPError } from './receive.js';

/** How long a connection can be idle */
const idleTimeout = Temporal.Duration.from({ minutes: 5 });

let server: SMTPServer | undefined;

/** Whether a mailbox is too full for a message of some size */
export async function isMailboxFull(userId: string, size: ByteSizeLike = 0): Promise<boolean> {
	const { user_size } = getConfig('@axium/email').limits;
	if (!user_size) return false;

	const { used } = await database
		.selectFrom('emails')
		.select(eb => eb.fn.sum('size').as('used'))
		.where('userId', '=', userId)
		.where('accountId', 'is', null)
		.executeTakeFirstOrThrow();

	return ByteSize.from(used ?? 0).add(size) > user_size;
}

async function checkRecipient(address: string, size: number): Promise<void> {
	const userIds = await recipientsOf(address);
	if (!userIds.length) throw new SMTPError(550, `There is no mailbox for ${address}`);
	for (const userId of userIds) if (await isMailboxFull(userId, size)) throw new SMTPError(452, `The mailbox of ${address} is full`);
}

function spoolDirectory(): string {
	const { temp_dir } = getConfig('@axium/email').uploads;
	try {
		mkdirSync(temp_dir, { recursive: true });
		return temp_dir;
	} catch (error) {
		io.warn(`email: could not use ${temp_dir} for incoming messages:`, io.errorText(error));
		return tmpdir();
	}
}

/** Save a message to a file while it is being sent, then store it in the recipients' mailboxes */
async function handleMessage(stream: SMTPServerDataStream, session: SMTPServerSession): Promise<void> {
	const path = join(spoolDirectory(), `email-${randomUUID()}.eml`);

	try {
		await pipeline(
			stream,
			async function* (chunks: AsyncIterable<Buffer>) {
				for await (const chunk of chunks) if (!stream.sizeExceeded) yield chunk;
			},
			createWriteStream(path, { mode: 0o600 })
		);

		if (stream.sizeExceeded) throw new SMTPError(552, 'The message is too large');

		const { mailFrom, rcptTo } = session.envelope;

		await receive(path, {
			sender: mailFrom ? mailFrom.address : '',
			recipients: rcptTo.map(({ address }) => address),
			ip: session.remoteAddress,
			helo: session.hostNameAppearsAs || undefined,
		});
	} finally {
		await rm(path, { force: true });
	}
}

/** Give the result of an operation to an SMTP callback, without exposing internal errors to the other server */
function respond(operation: Promise<void>, callback: (error?: Error | null) => void): void {
	operation.then(
		() => callback(),
		(error: unknown) => {
			if (error instanceof SMTPError) {
				io.debug('email: refused a message:', error.message);
				callback(error);
				return;
			}
			io.error('email: could not receive a message:', io.errorText(error));
			callback(new SMTPError(451, 'Temporary error, try again later'));
		}
	);
}

function tlsOptions(): SMTPServerOptions {
	const { inbound } = getConfig('@axium/email');

	const key_file = inbound.ssl_key || config.web.ssl_key;
	const cert_file = inbound.ssl_cert || config.web.ssl_cert;

	try {
		return { key: readFileSync(key_file), cert: readFileSync(cert_file) };
	} catch (e: any) {
		io.warn(`Inbound SMTP will not support STARTTLS (${e.message})`);
		return { hideSTARTTLS: true };
	}
}

export function startInbound(): void {
	if (server) return;

	const { inbound } = getConfig('@axium/email');

	if (!inbound.enabled) return;

	server = new SMTPServer({
		...tlsOptions(),
		name: hostname(),
		size: inbound.max_size ? Number(inbound.max_size.bytes) : undefined,
		disableReverseLookup: true,
		authOptional: true,
		disabledCommands: ['AUTH'],
		maxClients: inbound.max_clients,
		maxRecipients: 100,
		socketTimeout: idleTimeout.total('milliseconds'),
		onRcptTo({ address }, session, callback) {
			const { mailFrom } = session.envelope;
			const size = Number((mailFrom && mailFrom.args && mailFrom.args.SIZE) || 0);
			respond(checkRecipient(address, size), callback);
		},
		onData(stream, session, callback) {
			respond(handleMessage(stream, session), callback);
		},
	});

	server.on('error', e => io.warn('Inbound SMTP error: ' + io.errorText(e)));
	server.listen(inbound.port);
}

/** Stop accepting messages, waiting for ones that are being received */
export async function stopInbound(): Promise<void> {
	if (!server) return;
	const { promise, resolve } = Promise.withResolvers<void>();
	server.close(() => resolve());
	server = undefined;
	await promise;
}
