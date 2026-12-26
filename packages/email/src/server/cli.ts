import { config, hostname } from '@axium/server/config';
import { connect, database } from '@axium/server/database';
import * as jobs from '@axium/server/jobs';
import { program } from 'commander';
import * as io from 'ioium/node';
import { createPrivateKey, createPublicKey } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { styleText } from 'node:util';

const cli = program.command('email').helpGroup('Plugins:').description('CLI integration for @axium/email');

/** The DKIM TXT record for a private key */
function dkimRecord(privatePEM: string): string {
	const publicKey = createPublicKey(createPrivateKey(privatePEM)).export({ type: 'spki', format: 'der' }).toBase64();
	return `${config.email.dkim.selector}._domainkey.${hostname()}.\tIN\tTXT\t"v=DKIM1; k=rsa; p=${publicKey}"`;
}

cli.command('dns')
	.description('Print the DNS records needed to send and receive email')
	.action(() => {
		const domain = hostname();
		const host = new URL(config.origin).hostname;
		const { key_file } = config.email.dkim;

		console.log(styleText('whiteBright', '; Receiving (MX)'));
		console.log(`${domain}.\tIN\tMX\t10 ${host}.`);

		console.log(styleText('whiteBright', '\n; Sending (SPF)'));
		console.log(`${domain}.\tIN\tTXT\t"v=spf1 mx -all"`);

		console.log(styleText('whiteBright', '\n; DKIM'));
		if (key_file && existsSync(key_file)) {
			try {
				console.log(dkimRecord(readFileSync(key_file, 'utf8')));
			} catch (e) {
				io.warn('Could not read the DKIM key: ' + io.errorText(e));
			}
		} else {
			console.log(styleText('dim', '; Generate a DKIM key with `axium email dkim-keygen` first'));
		}

		console.log(styleText('whiteBright', '\n; DMARC'));
		console.log(`_dmarc.${domain}.\tIN\tTXT\t"v=DMARC1; p=quarantine; rua=mailto:postmaster@${domain}"`);
	});

cli.command('queue')
	.description('Show outbound messages that are waiting to be delivered or failed')
	.option('--retry', 'Retry failed messages now', false)
	.action(async (opt: { retry: boolean }) => {
		await using _ = connect();

		if (opt.retry) {
			const retried = (await jobs.retry('email.deliver')) + (await jobs.retry('email.submit'));
			io.info(`Marked ${retried} messages for retry.`);
			return;
		}

		const deliveries = await jobs.list<{ emailId: string; recipient: string }>('email.deliver');
		const submissions = await jobs.list<{ emailId: string; recipient?: string }>('email.submit');
		const queued = [...deliveries, ...submissions];

		if (!queued.length) {
			console.log(styleText(['italic', 'dim'], 'The queue is empty.'));
			return;
		}

		const ids = queued.map(job => job.input.emailId);
		const subjects = new Map(
			(await database.selectFrom('emails').select(['id', 'subject']).where('id', 'in', ids).execute()).map(email => [
				email.id,
				email.subject,
			])
		);

		for (const job of queued) {
			const color = job.state == 'failed' ? 'red' : job.state == 'running' ? 'green' : 'yellow';
			console.log(
				styleText(color, job.state.padEnd(7)),
				job.input.recipient ?? 'all recipients',
				styleText('dim', `(${job.attempts} attempts, next ${job.runAt.toISOString()})`),
				styleText('yellow', JSON.stringify(subjects.get(job.input.emailId) ?? null)),
				job.lastError ? styleText('red', job.lastError) : ''
			);
		}
	});

cli.command('accounts')
	.description('Show how many external accounts there are and whether they are in sync')
	.action(async () => {
		await using _ = connect();

		const counts = await database
			.selectFrom('email_external_accounts')
			.select(['problem', 'isImported', eb => eb.fn.countAll<number>().as('count')])
			.groupBy(['problem', 'isImported'])
			.orderBy('problem', order => order.asc().nullsFirst())
			.orderBy('isImported', 'desc')
			.execute();

		if (!counts.length) {
			console.log(styleText(['italic', 'dim'], 'There are no external accounts.'));
			return;
		}

		for (const { problem, isImported, count } of counts) {
			const state = isImported ? 'imported' : 'importing';
			console.log(
				styleText('whiteBright', String(count)),
				state,
				problem ? styleText('red', problem) : styleText('green', 'no problem')
			);
		}
	});
