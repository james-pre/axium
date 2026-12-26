import { database } from '@axium/server/database';
import { mailSource } from '@axium/server/email';
import type { ImapFlow } from 'imapflow';
import { sql } from 'kysely';
import { pick } from 'utilium';
import { composeBody } from '../compose.js';
import { mailFor, sendingKinds } from '../send.js';
import { metadataQuery, toMetadata } from './importer.js';
import { createFolder, type Mailbox } from './mailboxes.js';
import { addRemote, draftVersion } from './state.js';

/** How long servers have to store a message that was sent through them, before a copy is added */
const sentDelay = Temporal.Duration.from({ seconds: 30 });

/** How long a draft has to stay the same before it is copied to the other server */
const draftDelay = Temporal.Duration.from({ minutes: 1 });

interface Account {
	id: string;
	userId: string;
}

async function folderFor(client: ImapFlow, accountId: string, role: 'sent' | 'drafts'): Promise<Mailbox | null> {
	const mailbox = await database
		.selectFrom('email_mailboxes')
		.selectAll()
		.where('accountId', '=', accountId)
		.where('role', '=', role)
		.executeTakeFirst();
	return mailbox ?? (await createFolder(client, accountId, role));
}

function unlinkedEmails(accountId: string) {
	return database
		.selectFrom('emails')
		.selectAll('emails')
		.where('emails.accountId', '=', accountId)
		.where(eb =>
			eb.not(eb.exists(eb.selectFrom('email_remotes').select('email_remotes.id').whereRef('email_remotes.emailId', '=', 'emails.id')))
		);
}

type StoredEmail = Awaited<ReturnType<ReturnType<typeof unlinkedEmails>['executeTakeFirstOrThrow']>>;

/** Adds a message to a mailbox, and connects both if the server says where it is. */
async function append(client: ImapFlow, mailbox: Mailbox, email: StoredEmail, flags: string[]): Promise<void> {
	const mail = (await mailFor(email))();
	const source = await mailSource({ ...mail, bcc: email.bcc.map(({ name, address }) => ({ name: name ?? '', address })) });

	const lock = await client.getMailboxLock(mailbox.path);
	try {
		const appended = await client.append(mailbox.path, source, flags, email.date);
		if (!appended) throw new Error('The server refused a message');
		if (!appended.uid) return;
		const message = await client.fetchOne(String(appended.uid), metadataQuery, { uid: true });
		if (message) await database.transaction().execute(tx => addRemote(tx, email.id, mailbox, toMetadata(message)));
	} finally {
		lock.release();
	}
}

/** Messages that were already added, in case the server doesn't tell where */
export type Added = Set<string>;

/**
 * Copies messages that were sent through an account to it, unless the server did so itself.
 * @param check Looks for new messages in a mailbox
 */
export async function addSentMessages(
	client: ImapFlow,
	{ id }: Account,
	added: Added,
	check: (mailbox: Mailbox) => Promise<void>
): Promise<void> {
	const sent = () =>
		unlinkedEmails(id)
			.where('folder', '=', 'sent')
			.where('moved', '<', sql<Date>`now() - ${sentDelay.toString()}::interval`)
			.where(eb =>
				eb.not(
					eb.exists(
						eb
							.selectFrom('jobs')
							.select('jobs.id')
							.where('kind', 'in', sendingKinds)
							.where('state', '!=', 'failed')
							.where(sql<boolean>`input->>'emailId' = emails.id::text`)
					)
				)
			);

	const waiting = await sent().execute();
	if (!waiting.some(email => !added.has(email.id))) return;

	const mailbox = await folderFor(client, id, 'sent');
	if (!mailbox) return;

	await check(mailbox);

	for (const email of await sent().execute()) {
		if (added.has(email.id)) continue;
		added.add(email.id);
		await append(client, mailbox, email, ['\\Seen']);
	}
}

/** Copies drafts that were written here to the other server, replacing their earlier versions. */
export async function addDrafts(client: ImapFlow, { id: accountId, userId }: Account, added: Added): Promise<void> {
	const drafts = await database
		.selectFrom('emails')
		.leftJoin('email_remotes as remote', 'remote.emailId', 'emails.id')
		.selectAll('emails')
		.select(['remote.id as remoteId', draftVersion.as('version')])
		.where('emails.accountId', '=', accountId)
		.where('emails.folder', '=', 'drafts')
		.where('emails.date', '<', sql<Date>`now() - ${draftDelay.toString()}::interval`)
		.where(sql<boolean>`remote.draft IS DISTINCT FROM ${draftVersion}`)
		.execute();

	for (const { remoteId, version, ...draft } of drafts) {
		if (added.has(version)) continue;
		added.add(version);

		const mailbox = await folderFor(client, accountId, 'drafts');
		if (!mailbox) return;

		const body = await composeBody(userId, pick(draft, 'content', 'text', 'quote')).catch(() => pick(draft, 'text', 'html'));

		if (remoteId)
			await database.updateTable('email_remotes').set({ emailId: null, isDeleted: true }).where('id', '=', remoteId).execute();
		await append(client, mailbox, { ...draft, ...body }, ['\\Draft', '\\Seen']);
	}
}
