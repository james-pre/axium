import { verifySubmission, type SubmissionServer } from '@axium/server/email';
import { ImapFlow, type ImapFlowOptions } from 'imapflow';
import type { X509Certificate } from 'node:crypto';
import { once } from 'node:events';
import { Resolver } from 'node:dns/promises';
import { connect as connectSocket, isIP, type Socket } from 'node:net';
import { connect as connectTLS, type ConnectionOptions } from 'node:tls';
import type { MailServer, ServerCertificate, ServerCheck, SuggestedServers } from '../../common.js';
import { resolveHost } from './addresses.js';
import { AccountError, problemOf } from './problems.js';

/** How long connecting and logging in can take */
const connectTimeout = Temporal.Duration.from({ seconds: 20 });

/** How long a connection can be without any traffic */
const idleTimeout = Temporal.Duration.from({ minutes: 5 });

/** How long to wait after the last command before listening for changes */
const idleDelay = Temporal.Duration.from({ seconds: 1 });

/** The largest part of a message that is loaded, in bytes */
export const maxMessageSize = 60_000_000;

interface Endpoint {
	/** The IP address, which was checked */
	host: string;
	port: number;
	secure: boolean;
	tls: ConnectionOptions;
}

/** Only trusts one certificate, whoever issued it. */
function pinned(certificate: string): ConnectionOptions {
	return { ca: certificate, allowPartialTrustChain: true, checkServerIdentity: () => undefined };
}

async function endpointOf({ host, port, encryption, certificate }: MailServer): Promise<Endpoint> {
	return {
		host: await resolveHost(host, port),
		port,
		secure: encryption == 'tls',
		tls: {
			servername: isIP(host) ? undefined : host,
			minVersion: 'TLSv1.2',
			...(certificate ? pinned(certificate) : {}),
		},
	};
}

/** Connects to an IMAP server and logs in. The caller has to close the connection. */
export async function openIMAP(server: MailServer, password: string, options: ImapFlowOptions = {}): Promise<ImapFlow> {
	const { tls, secure, ...endpoint } = await endpointOf(server);

	const client = new ImapFlow({
		...endpoint,
		secure,
		doSTARTTLS: secure ? undefined : true,
		servername: tls.servername,
		tls,
		auth: { user: server.username, pass: password },
		logger: false,
		clientInfo: { name: 'Axium', version: false, vendor: false, os: false, 'os-version': false, 'support-url': false },
		connectionTimeout: connectTimeout.total('milliseconds'),
		greetingTimeout: connectTimeout.total('milliseconds'),
		socketTimeout: idleTimeout.total('milliseconds'),
		autoIdleDelay: idleDelay.total('milliseconds'),
		maxLineLength: maxMessageSize,
		maxLiteralSize: 2 * maxMessageSize,
		maxResponseSize: 3 * maxMessageSize,
		...options,
	});

	// Operations that are running reject with the error
	client.on('error', () => client.close());

	try {
		await client.connect();
		return client;
	} catch (error) {
		client.close();
		throw error;
	}
}

export async function submissionServer(server: MailServer, password: string): Promise<SubmissionServer> {
	return { ...(await endpointOf(server)), auth: { user: server.username, pass: password } };
}

type Protocol = 'imap' | 'smtp';

/** What the server says before encryption and once it is ready for it */
const responses = {
	imap: { greeting: /^\* OK[^\n]*\n/i, ready: /^a1 OK[^\n]*\n/im },
	smtp: { greeting: /^220 [^\n]*\n/m, ready: /^220 [^\n]*\n/m },
} as const;

/** The largest response before encryption, in characters */
const maxResponseLength = 10_000;

async function waitFor(socket: Socket, pattern: RegExp): Promise<void> {
	let received = '';
	while (!pattern.test(received)) {
		const [chunk] = (await once(socket, 'data')) as [Buffer];
		received += chunk.toString('latin1');
		if (received.length > maxResponseLength) throw new AccountError('unsupported', 'Unexpected response');
	}
}

/** Gets the certificate of a server without logging in or trusting it. */
async function offeredCertificate(server: MailServer, protocol: Protocol): Promise<X509Certificate | undefined> {
	const { host, port, secure, tls } = await endpointOf(server);
	const signal = AbortSignal.timeout(connectTimeout.total('milliseconds'));
	const socket = connectSocket({ host, port, signal });
	try {
		await once(socket, 'connect');

		if (!secure) {
			const { greeting, ready } = responses[protocol];
			await waitFor(socket, greeting);
			if (protocol == 'smtp') {
				socket.write('EHLO localhost\r\n');
				await waitFor(socket, /^250 [^\n]*\n/m);
			}
			socket.write(protocol == 'imap' ? 'a1 STARTTLS\r\n' : 'STARTTLS\r\n');
			await waitFor(socket, ready);
		}

		const encrypted = connectTLS({ socket, servername: tls.servername, rejectUnauthorized: false });
		await once(encrypted, 'secureConnect', { signal });
		return encrypted.getPeerX509Certificate();
	} finally {
		socket.destroy();
	}
}

/** A certificate that the user can choose to trust */
async function untrustedCertificate(server: MailServer, protocol: Protocol): Promise<ServerCertificate | null> {
	const certificate = await offeredCertificate(server, protocol).catch(() => undefined);
	if (!certificate) return null;

	const { fingerprint256: fingerprint, subject, issuer, validFromDate: validFrom, validToDate: validTo } = certificate;
	const now = new Date();
	if (now < validFrom || now > validTo) return null;
	return { pem: certificate.toString(), fingerprint, subject, issuer, validFrom, validTo };
}

/** Tries to log in to a server. */
export async function checkServer(server: MailServer, password: string, protocol: Protocol): Promise<ServerCheck> {
	try {
		if (protocol == 'imap') {
			const client = await openIMAP(server, password, { disableAutoIdle: true });
			await client.logout().catch(() => client.close());
		} else await verifySubmission(await submissionServer(server, password));
		return { problem: null };
	} catch (error) {
		const problem = problemOf(error);
		if (problem == 'certificate') return { problem, certificate: await untrustedCertificate(server, protocol) };
		return { problem: problem == 'unknown' ? 'unsupported' : problem };
	}
}

/** How long finding out which servers a domain has can take */
const lookupTimeout = Temporal.Duration.from({ seconds: 2 });

const dns = new Resolver({ timeout: lookupTimeout.total('milliseconds'), tries: 1 });

interface Service {
	host: string;
	port: number;
}

/** The first server that a domain announces for a service */
async function announced(service: string, domain: string): Promise<Service | undefined> {
	const records = await dns.resolveSrv(`_${service}._tcp.${domain}`).catch(() => []);
	const [best] = records
		.filter(({ name }) => name)
		.sort((first, second) => first.priority - second.priority || second.weight - first.weight);
	return best && { host: best.name, port: best.port };
}

/** Servers that an address likely uses, which its domain may announce */
export async function suggestServers(address: string): Promise<SuggestedServers> {
	const domain = address.split('@').at(-1)!;

	const [imaps, imap, submissions, submission] = await Promise.all(
		['imaps', 'imap', 'submissions', 'submission'].map(service => announced(service, domain))
	);

	const incoming = imaps ?? imap ?? { host: `imap.${domain}`, port: 993 };
	const outgoing = submissions ?? submission ?? { host: `smtp.${domain}`, port: 465 };

	return {
		incoming: { ...incoming, encryption: !imaps && imap ? 'starttls' : 'tls', username: address },
		outgoing: { ...outgoing, encryption: !submissions && submission ? 'starttls' : 'tls', username: address },
	};
}
