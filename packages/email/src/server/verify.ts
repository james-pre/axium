import { getConfig } from '@axium/core/plugins';
import { hostname } from '@axium/server/config';
import * as io from 'ioium/node';
import { authenticate, type DNSResolver } from 'mailauth';
import { Resolver } from 'node:dns/promises';
import { createReadStream } from 'node:fs';
import { setTimeout } from 'node:timers/promises';
import { CheckResult, type Verification } from '../common.js';

export interface Envelope {
	/** Address from MAIL FROM, which is empty for bounces */
	sender: string;
	recipients: string[];
	/** IP address of the connecting server */
	ip: string;
	/** Name the connecting server gave */
	helo?: string;
}

/** Longest time that checking a message can take */
const timeout = Temporal.Duration.from({ seconds: 45 });

/** Longest time to wait for each DNS server */
const lookupTimeout = Temporal.Duration.from({ seconds: 3 });

const dns = new Resolver({ timeout: lookupTimeout.total('milliseconds'), tries: 2 });

const defaultResolver: DNSResolver = (domain, type) => dns.resolve(domain, type) as ReturnType<DNSResolver>;

function sameOrSubdomain(domain: string | undefined, parent: string): boolean {
	domain = domain?.toLowerCase();
	return !!domain && (domain == parent || domain.endsWith('.' + parent));
}

const unfinished: Verification = { result: 'error', dkim: [] };

/** Check whether a received message is from the domain in its From header */
export async function verify(path: string, envelope: Envelope, resolver: DNSResolver = defaultResolver): Promise<Verification> {
	const controller = new AbortController();
	const stream = createReadStream(path);

	try {
		const checks = await Promise.race([
			authenticate(stream, {
				ip: envelope.ip,
				helo: envelope.helo,
				sender: envelope.sender,
				mta: hostname(),
				disableBimi: true,
				resolver,
			}),
			setTimeout(timeout.total('milliseconds'), null, { signal: controller.signal }),
		]);

		if (!checks) {
			io.warn('email: checking the sender of a message took too long');
			return unfinished;
		}

		const spf = checks.spf ? { result: CheckResult.parse(checks.spf.status.result), domain: checks.spf.domain } : null;
		const dkim = checks.dkim.results
			.filter(signature => signature.signingDomain)
			.map(signature => ({ result: CheckResult.parse(signature.status.result), domain: signature.signingDomain }));

		const verification: Verification = {
			result: 'none',
			spf,
			dkim,
			dmarc: checks.dmarc ? CheckResult.parse(checks.dmarc.status.result) : null,
			arc: checks.arc ? CheckResult.parse(checks.arc.status.result) : null,
		};

		const { policy } = checks.dmarc || {};
		if (policy == 'none' || policy == 'quarantine' || policy == 'reject') verification.policy = policy;

		if (!checks.dmarc) {
			// The From header is missing, has several authors, or can't be understood
			verification.result = checks.dmarcSkipReason ? 'fail' : 'error';
			return verification;
		}

		if (verification.dmarc == 'pass' || verification.dmarc == 'fail') {
			verification.result = verification.dmarc;
			return verification;
		}

		if (verification.dmarc == 'temperror') {
			verification.result = 'error';
			return verification;
		}

		const from = checks.dkim.headerFrom[0]?.split('@').at(-1)?.toLowerCase() ?? '';
		const signed = dkim.some(({ result, domain }) => result == 'pass' && sameOrSubdomain(from, domain ?? ''));

		if (signed || (spf?.result == 'pass' && sameOrSubdomain(from, spf.domain))) verification.result = 'pass';
		else if (spf?.result == 'fail' && !dkim.some(({ result }) => result == 'pass')) verification.result = 'fail';

		return verification;
	} catch (error) {
		io.warn('email: could not check the sender of a message:', io.errorText(error));
		return unfinished;
	} finally {
		controller.abort();
		stream.destroy();
	}
}

export type Verdict = 'accept' | 'spam' | 'reject';

/** What to do with a message, given how checking its sender went */
export function judge(verification: Verification, fromAddress: string): Verdict {
	const { spoofed } = getConfig('@axium/email').inbound;
	const claimsLocal = fromAddress.toLowerCase().endsWith('@' + hostname());

	if (verification.result == 'pass') return 'accept';
	if (verification.result != 'fail' && !claimsLocal) return 'accept';
	if (spoofed == 'inbox') return 'accept';
	if (verification.dmarc == 'fail' && verification.policy == 'none' && !claimsLocal) return 'accept';

	// Forwarding breaks the checks, and a valid ARC chain means that the message was likely forwarded
	const refuse = spoofed == 'policy' && verification.policy == 'reject' && verification.arc != 'pass';
	return refuse ? 'reject' : 'spam';
}
