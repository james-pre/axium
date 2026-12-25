import { config, hostname } from '@axium/server/config';
import * as locales from '@james-pre/locales';
import * as io from 'ioium/node';
import { readFileSync } from 'node:fs';
import { createTransport, type Transporter, type SendMailOptions } from 'nodemailer';
import type { ConnectionOptions } from 'node:tls';
import { pick } from 'utilium';
import * as z from 'zod';
import * as cfg from './config_types.js';
import { resolveMx } from 'node:dns/promises';

export type { SendMailOptions };

export const MxConfig = z.object({
	host: z.string(),
	port: cfg.port,
	auth: z
		.object({
			user: z.string(),
			pass: z.string().register(locales.zod, { secret: true }),
		})
		.optional(),
	secure: cfg.bool,
});
export interface MxConfig extends z.infer<typeof MxConfig> {}

export interface Exchange extends MxConfig {
	/** Whether encryption is only used when possible, without checking who the server is */
	opportunistic?: boolean;
}

/** A delivery that will not succeed by trying again */
export class PermanentDeliveryError extends Error {
	name = 'PermanentDeliveryError';
}

function transporterFor(exchange: Exchange): Transporter {
	const { key_file, selector: keySelector } = config.email.dkim;

	let dkimOptions;
	if (key_file) {
		try {
			dkimOptions = { domainName: hostname(), keySelector, privateKey: readFileSync(key_file, 'utf8') };
		} catch (e: any) {
			io.warn(`Could not read DKIM key: ${e.message}`);
		}
	}

	return createTransport({
		...pick(exchange, 'host', 'port', 'secure'),
		auth: exchange.auth?.user ? exchange.auth : undefined,
		name: hostname(),
		dkim: dkimOptions,
		connectionTimeout: 30_000,
		tls: { rejectUnauthorized: !exchange.opportunistic },
	});
}

/** The servers that receive mail for a domain, in the order they should be tried */
export async function exchangesFor(domain: string): Promise<string[]> {
	try {
		const records = await resolveMx(domain);
		if (records.length == 1 && !records[0].exchange) throw new PermanentDeliveryError(`${domain} does not accept email`);
		if (records.length) return records.sort((a, b) => a.priority - b.priority).map(record => record.exchange);
	} catch (error: any) {
		if (error.code == 'ENOTFOUND') throw new PermanentDeliveryError(`The domain ${domain} does not exist`);
		if (error.code != 'ENODATA') throw error;
	}

	return [domain];
}

/** Whether a server refused the message itself, rather than the connection */
function isRefusal(error: any): boolean {
	return error?.responseCode >= 500 && ['MAIL FROM', 'RCPT TO', 'DATA'].includes(error.command);
}

/**
 * Send a message to a single recipient, using the relay or the recipient's mail servers.
 * `email` can be a function if it has streams, since those can only be used for one attempt.
 * @throws a {@link PermanentDeliveryError} if the message was refused
 */
export async function sendMail(to: string, email: SendMailOptions | (() => SendMailOptions)): Promise<void> {
	const { relay } = config.email;

	const exchanges: Exchange[] = relay.host
		? [relay]
		: (await exchangesFor(to.split('@').at(-1)!)).slice(0, 3).map(host => ({ host, port: 25, secure: false, opportunistic: true }));

	let lastError: unknown;
	for (const exchange of exchanges) {
		try {
			await transporterFor(exchange).sendMail(typeof email == 'function' ? email() : email);
			return;
		} catch (error) {
			if (isRefusal(error)) throw new PermanentDeliveryError(io.errorText(error), { cause: error });
			lastError = error;
		}
	}
	throw lastError;
}

/** A server that sends messages for people with an account on it */
export interface SubmissionServer {
	/** Host name or IP address to connect to */
	host: string;
	port: number;
	/** Use TLS from the start instead of STARTTLS, one of which is always used */
	secure: boolean;
	auth: { user: string; pass: string };
	tls?: ConnectionOptions;
}

function submissionTransport({ secure, ...server }: SubmissionServer) {
	return createTransport({
		...server,
		secure,
		requireTLS: !secure,
		name: hostname(),
		connectionTimeout: 30_000,
	});
}

/** Checks that a server accepts the credentials, without sending anything. */
export async function verifySubmission(server: SubmissionServer): Promise<void> {
	const transport = submissionTransport(server);
	try {
		await transport.verify();
	} finally {
		transport.close();
	}
}

/**
 * Send a message to all of its recipients through an account on another server.
 * @returns the recipients that were refused
 * @throws a {@link PermanentDeliveryError} if the message was refused
 */
export async function submitMail(server: SubmissionServer, email: SendMailOptions): Promise<string[]> {
	try {
		const { rejected } = await submissionTransport(server).sendMail(email);
		return rejected.map((recipient: string | { address: string }) => (typeof recipient == 'string' ? recipient : recipient.address));
	} catch (error) {
		if (isRefusal(error)) throw new PermanentDeliveryError(io.errorText(error), { cause: error });
		throw error;
	}
}

/** The source of a message as it would be sent, including blind copies */
export async function mailSource(email: SendMailOptions): Promise<Uint8Array> {
	const { message } = await createTransport({ streamTransport: true, buffer: true, newline: 'windows' }).sendMail(email);
	return message as Buffer;
}
