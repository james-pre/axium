import features from '@axium/core/features';
import { getConfig } from '@axium/core/plugins';
import { database, type Schema } from '@axium/server/database';
import { listen } from '@axium/server/db/connection';
import * as jobs from '@axium/server/jobs';
import { notify } from '@axium/server/notifications';
import type { ImapFlow } from 'imapflow';
import * as io from 'ioium/node';
import ByteSize from '@james-pre/byte-size';
import { sql, type Selectable } from 'kysely';
import { setTimeout } from 'node:timers/promises';
import * as z from 'zod';
import { accountsFeature, type AccountProblem } from '../../common.js';
import { ChangeSender } from './changes.js';
import { maxMessageSize, openIMAP } from './connection.js';
import { decrypt } from './credentials.js';
import { limitDeviceMessages } from './devices.js';
import { attachKnown, flagsOf, importMessage, metadataQuery, toMetadata, type Metadata } from './importer.js';
import { findMailboxes, type ListedMailbox, type Mailbox } from './mailboxes.js';
import { addDrafts, addSentMessages, type Added } from './outbox.js';
import { problemOf } from './problems.js';
import { applyFlags, applyRemote, removeLocations, type FlagChange, type Flags } from './state.js';

type Account = Selectable<Schema['email_external_accounts']>;

/** The Postgres notification channel used to tell connections about changes, with account IDs as payloads */
const channel = 'axium_email_accounts';

/** How many messages are looked at, and at most loaded, at once */
const chunkSize = 100;

/** How many changed flags are saved at once */
const flagBatchSize = 1000;

/** How much of messages is loaded at once */
const maxBatchSize = ByteSize.from('5 MB');

/** How often changes and new messages are handled while importing */
const interruptInterval = Temporal.Duration.from({ seconds: 15 });

/** How often all flags are compared on servers that can't tell which ones changed */
const flagInterval = Temporal.Duration.from({ hours: 1 });

/** How long to wait before looking again for messages that are no longer in any mailbox */
const missingDelay = Temporal.Duration.from({ seconds: 10 });

/** How long after a change to look for sent messages and drafts, which are only copied after a while */
const outboxDelay = Temporal.Duration.from({ seconds: 65 });

/** How long many messages have to be missing before they are deleted here, in case the other server only lost them for a while */
const massDeletionDelay = Temporal.Duration.from({ hours: 24 });

/** How many messages can be missing at once without waiting longer */
const normalDeletions = 100;

/** The first and longest time to wait before connecting again */
const reconnectDelays = {
	temporary: { first: Temporal.Duration.from({ seconds: 15 }), longest: Temporal.Duration.from({ minutes: 30 }) },
	/** For problems that the user likely has to solve */
	permanent: { first: Temporal.Duration.from({ minutes: 30 }), longest: Temporal.Duration.from({ hours: 12 }) },
};

const permanentProblems: AccountProblem[] = ['refused', 'certificate', 'login', 'unsupported'];

function elapsed(since: Date): Temporal.Duration {
	return since.toTemporalInstant().until(Temporal.Now.instant());
}

function isLonger(first: Temporal.Duration, second: Temporal.Duration): boolean {
	return Temporal.Duration.compare(first, second) > 0;
}

function isPast(time: Temporal.Instant): boolean {
	return Temporal.Instant.compare(Temporal.Now.instant(), time) >= 0;
}

/** Keeps an account in sync while connected. */
class AccountSession {
	protected readonly sender: ChangeSender;
	protected readonly added: Added = new Set();

	protected wake = Promise.withResolvers<void>();
	protected hasLocalChanges = true;
	protected hasInboxChanges = false;
	protected nextPass = Temporal.Now.instant();
	/** When to look for messages that were too new to be copied to the other server */
	protected nextOutboxCheck: Temporal.Instant | null = Temporal.Now.instant().add(outboxDelay);
	protected lastInterrupt = Temporal.Now.instant();
	/** Where new messages in the inbox start */
	protected nextInboxUid = 0;
	protected isFull = false;

	public constructor(
		protected readonly account: Account,
		protected readonly client: ImapFlow,
		protected readonly signal: AbortSignal
	) {
		this.sender = new ChangeSender(client, account);

		const inboxChanged = () => {
			this.hasInboxChanges = true;
			this.wake.resolve();
		};
		client.on('exists', inboxChanged);
		client.on('expunge', inboxChanged);
		client.on('flags', inboxChanged);
		client.on('highestModseq', inboxChanged);
		client.on('close', () => this.wake.resolve());
		signal.addEventListener('abort', () => client.close(), { once: true });
	}

	/** Handles changes that were made here. */
	public localChanged(): void {
		this.hasLocalChanges = true;
		this.nextOutboxCheck = Temporal.Now.instant().add(outboxDelay);
		this.wake.resolve();
	}

	/** Checks everything again. */
	public checkNow(): void {
		this.nextPass = Temporal.Now.instant();
		this.wake.resolve();
	}

	/** Runs until the connection ends or `isFinished` says so. */
	public async run(isFinished: () => Promise<boolean>): Promise<void> {
		for (;;) {
			this.wake = Promise.withResolvers();

			if (isPast(this.nextPass)) {
				await this.syncEverything();
				if (await isFinished()) return;
			}
			if (this.hasInboxChanges) await this.syncInbox();
			if (this.nextOutboxCheck && isPast(this.nextOutboxCheck)) {
				this.nextOutboxCheck = null;
				this.hasLocalChanges = true;
			}
			if (this.hasLocalChanges) await this.sendChanges();
			await this.watchInbox();

			if (!this.client.usable) {
				this.signal.throwIfAborted();
				throw Object.assign(new Error('The connection was closed'), { code: 'NoConnection' });
			}

			const next = [this.nextPass, this.nextOutboxCheck]
				.filter(time => time != null)
				.sort((first, second) => Temporal.Instant.compare(first, second))[0];
			const wait = Temporal.Now.instant().until(next).total('milliseconds');
			const timer = new AbortController();
			await Promise.race([this.wake.promise, setTimeout(Math.max(wait, 0), null, { signal: timer.signal }).catch(() => null)]);
			timer.abort();
		}
	}

	protected async syncEverything(): Promise<void> {
		const {
			rows: [{ now: start }],
		} = await sql<{ now: Date }>`SELECT now()`.execute(database);

		const { mailboxes, affected } = await findMailboxes(this.client, this.account);
		for (const remoteId of affected) await applyRemote(remoteId, { isMoved: true });

		const inbox = mailboxes.find(({ role }) => role == 'inbox');
		if (inbox && !this.nextInboxUid) this.nextInboxUid = Number(inbox.uidNext ?? inbox.status?.uidNext ?? 0);

		this.isFull = false;
		await this.updateTotal(mailboxes);

		for (const mailbox of mailboxes) {
			if (this.needsCheck(mailbox)) await this.syncMailbox(mailbox);
		}
		this.sender.outdated.clear();

		const hasMissing = await this.removeMissing(start);
		const { interval } = getConfig('@axium/email').accounts;
		this.nextPass = Temporal.Now.instant().add(hasMissing ? missingDelay : interval);

		const problem = this.isFull ? 'full' : this.sender.hasRefused ? 'changes' : null;
		await database
			.updateTable('email_external_accounts')
			.set({ synced: sql<Date>`now()`, isImported: this.isFull ? undefined : true, problem, failures: 0 })
			.where('id', '=', this.account.id)
			.execute();
		await this.updateProgress();
		await limitDeviceMessages(this.account.id);

		// Changes that weren't announced are sent as well
		this.hasLocalChanges = true;
	}

	protected needsCheck({ id, status, uidValidity, uidNext, highestModseq, messages, unseen, checked }: ListedMailbox): boolean {
		if (this.sender.outdated.delete(id)) return true;
		if (!status || !checked || uidNext == null) return true;
		if (status.uidValidity != uidValidity || status.uidNext != Number(uidNext) || status.messages != messages) return true;
		if (status.highestModseq && highestModseq) return status.highestModseq != highestModseq;
		return status.unseen != unseen || isLonger(elapsed(checked), flagInterval);
	}

	/** Compares the messages in a mailbox with the ones that are here. */
	protected async syncMailbox(mailbox: Mailbox): Promise<void> {
		const { client } = this;
		const lock = await client.getMailboxLock(mailbox.path);

		let missing: number[];
		let state: Partial<Mailbox>;

		try {
			// A mailbox that is already open doesn't have the latest numbers
			await client.noop();
			const opened = client.mailbox;
			if (!opened) return;
			const { uidValidity, uidNext, exists, highestModseq } = opened;

			if (mailbox.uidValidity != uidValidity) {
				if (mailbox.uidValidity != null) await this.forget(mailbox);
				Object.assign(mailbox, { uidValidity, firstNew: BigInt(uidNext), highestModseq: null });
				await database
					.updateTable('email_mailboxes')
					.set({ uidValidity, firstNew: BigInt(uidNext), highestModseq: null, uidNext: null })
					.where('id', '=', mailbox.id)
					.execute();
			}

			const known = await this.knownMessages(mailbox);
			const present = exists ? await this.search({ deleted: false }) : [];

			const presentIds = new Set(present);
			const gone = known
				.keys()
				.filter(uid => !presentIds.has(uid))
				.toArray();
			for (const remoteId of await removeLocations(database, mailbox.id, gone)) await applyRemote(remoteId, { isMoved: true });

			if (known.size && present.length) await this.syncFlags(mailbox, known);

			const { since } = this.account;
			const recent = since && present.length ? await this.search({ deleted: false, since }) : present;
			missing = recent.filter(uid => !known.has(uid)).sort((first, second) => second - first);

			state = {
				uidNext: BigInt(uidNext),
				highestModseq: highestModseq ?? null,
				messages: exists,
				unseen: exists ? (await this.search({ seen: false })).length : 0,
			};
		} finally {
			lock.release();
		}

		if (!(await this.importMessages(mailbox, missing))) return;
		await database
			.updateTable('email_mailboxes')
			.set({ ...state, checked: sql<Date>`now()` })
			.where('id', '=', mailbox.id)
			.execute();
	}

	protected async search(query: { deleted?: boolean; seen?: boolean; since?: Date; uid?: string }): Promise<number[]> {
		const found = await this.client.search(query, { uid: true, strict: true });
		if (!found) throw new Error('The server could not list messages');
		return found;
	}

	/** Forgets where messages are in a mailbox, after the server numbered them anew. */
	protected async forget({ id }: Mailbox): Promise<void> {
		await sql`
			WITH removed AS (DELETE FROM email_locations WHERE "mailboxId" = ${id} RETURNING "remoteId")
			UPDATE email_remotes SET "missingSince" = now() WHERE "missingSince" IS NULL AND id IN (SELECT "remoteId" FROM removed)
				AND NOT EXISTS (SELECT FROM email_locations AS other WHERE other."remoteId" = email_remotes.id AND other."mailboxId" != ${id})
		`.execute(database);
	}

	protected async knownMessages({ id }: Mailbox): Promise<Map<number, Flags & { remoteId: string }>> {
		const locations = await database
			.selectFrom('email_locations')
			.select(['uid', 'remoteId', 'read', 'starred'])
			.where('mailboxId', '=', id)
			.execute();
		return new Map(locations.map(({ uid, ...location }) => [Number(uid), location]));
	}

	protected async syncFlags(mailbox: Mailbox, known: Map<number, Flags & { remoteId: string }>): Promise<void> {
		const { highestModseq } = mailbox;
		const options = highestModseq ? { uid: true, changedSince: highestModseq } : { uid: true };

		let changes: FlagChange[] = [];
		for await (const message of this.client.fetch('1:*', { uid: true, flags: true }, options)) {
			const previous = known.get(message.uid);
			if (!previous) continue;

			const { read, starred } = flagsOf(message);
			if (read == previous.read && starred == previous.starred) continue;

			changes.push({
				uid: message.uid,
				remoteId: previous.remoteId,
				read: read == previous.read ? undefined : read,
				starred: starred == previous.starred ? undefined : starred,
			});
			if (changes.length < flagBatchSize) continue;
			await applyFlags(mailbox.id, changes);
			changes = [];
		}
		await applyFlags(mailbox.id, changes);
	}

	/** Stores messages that aren't here yet, returning whether that is all of them. */
	protected async importMessages(mailbox: Mailbox, uids: number[]): Promise<boolean> {
		for (let start = 0; start < uids.length; start += chunkSize) {
			this.signal.throwIfAborted();
			if (await this.exceedsLimit()) return false;

			const lock = await this.client.getMailboxLock(mailbox.path);
			try {
				await this.importChunk(mailbox, uids.slice(start, start + chunkSize));
			} finally {
				lock.release();
			}

			await this.updateProgress();
			await this.interrupt(mailbox);
		}
		return true;
	}

	protected async importChunk(mailbox: Mailbox, uids: number[]): Promise<void> {
		const messages = await this.client.fetchAll(uids.join(','), metadataQuery, { uid: true });
		const unknown = await attachKnown(
			mailbox,
			messages.map(toMetadata).sort((first, second) => second.uid - first.uid)
		);

		let batch: Metadata[] = [];
		let size = ByteSize.from(0);
		for (const message of unknown) {
			if (batch.length && size.add(message.size) > maxBatchSize) {
				await this.download(mailbox, batch);
				[batch, size] = [[], ByteSize.from(0)];
			}
			batch.push(message);
			size = size.add(message.size);
		}
		if (batch.length) await this.download(mailbox, batch);
	}

	protected async download(mailbox: Mailbox, messages: Metadata[]): Promise<void> {
		const byUid = new Map(messages.map(message => [message.uid, message]));
		const range = messages.map(({ uid }) => uid).join(',');

		for await (const { uid, source } of this.client.fetch(range, { uid: true, source: { maxLength: maxMessageSize } }, { uid: true })) {
			const message = byUid.get(uid);
			if (!message || !source) continue;
			// Identical messages in the same mailbox are only stored once
			const [unknown] = await attachKnown(mailbox, [message]);
			if (!unknown) continue;
			try {
				if (await importMessage(this.account, mailbox, unknown, new Uint8Array(source))) this.hasLocalChanges = true;
			} catch (error) {
				// The others can still be imported, and this one is tried again when the mailbox is checked
				io.warn(`email: could not import a message (${mailbox.path}, UID ${uid}):`, io.errorText(error));
			}
		}
	}

	/** Handles what shouldn't wait until everything is imported. */
	protected async interrupt(importing: Mailbox): Promise<void> {
		if (this.hasLocalChanges) await this.sendChanges();

		if (!isLonger(this.lastInterrupt.until(Temporal.Now.instant()), interruptInterval)) return;
		this.lastInterrupt = Temporal.Now.instant();
		await limitDeviceMessages(this.account.id);

		const inbox = await this.inbox();
		if (!inbox || !this.nextInboxUid) return;

		const lock = await this.client.getMailboxLock(inbox.path);
		try {
			if (inbox.id == importing.id) await this.client.noop();
			// The range includes the last message even if there are no new ones
			const added = (await this.search({ deleted: false, uid: `${this.nextInboxUid}:*` })).filter(uid => uid >= this.nextInboxUid);
			if (!added.length) return;
			const known = await this.knownMessages(inbox);
			const unknown = added.filter(uid => !known.has(uid)).slice(-chunkSize);
			if (unknown.length) await this.importChunk(inbox, unknown);
			this.nextInboxUid = Math.max(...added) + 1;
		} finally {
			lock.release();
		}
	}

	protected async inbox(): Promise<Mailbox | undefined> {
		return await database
			.selectFrom('email_mailboxes')
			.selectAll()
			.where('accountId', '=', this.account.id)
			.where('role', '=', 'inbox')
			.executeTakeFirst();
	}

	protected async syncInbox(): Promise<void> {
		this.hasInboxChanges = false;
		const inbox = await this.inbox();
		if (!inbox) return;
		await this.syncMailbox(inbox);
		await this.updateProgress();

		const missing = await database
			.selectFrom('email_remotes')
			.select('id')
			.where('accountId', '=', this.account.id)
			.where(eb => eb.not(eb.exists(eb.selectFrom('email_locations').select('uid').whereRef('remoteId', '=', 'email_remotes.id'))))
			.limit(1)
			.executeTakeFirst();
		if (!missing) return;

		// It was likely moved to another mailbox
		const soon = Temporal.Now.instant().add(missingDelay);
		if (Temporal.Instant.compare(soon, this.nextPass) < 0) this.nextPass = soon;
	}

	protected async sendChanges(): Promise<void> {
		this.hasLocalChanges = false;
		await this.sender.send();
		await addDrafts(this.client, this.account, this.added);
		await addSentMessages(this.client, this.account, this.added, mailbox => this.syncMailbox(mailbox));
		await this.sender.send();
		if (this.sender.outdated.size) this.nextPass = Temporal.Now.instant();
	}

	/** Leaves the inbox open, so that the server tells about changes in it. */
	protected async watchInbox(): Promise<void> {
		const inbox = await this.inbox();
		if (!inbox) return;
		const lock = await this.client.getMailboxLock(inbox.path);
		lock.release();
	}

	/**
	 * Deletes messages that are no longer on the other server.
	 * @param start When checking all mailboxes started, since messages can move while that happens
	 * @returns whether there are messages that may be deleted the next time
	 */
	protected async removeMissing(start: Date): Promise<boolean> {
		const { id: accountId } = this.account;

		await sql`
			UPDATE email_remotes SET "missingSince" = now() WHERE "accountId" = ${accountId} AND "missingSince" IS NULL
				AND NOT EXISTS (SELECT FROM email_locations WHERE "remoteId" = email_remotes.id)
		`.execute(database);

		const { count, total } = await database
			.selectFrom('email_remotes')
			.where('accountId', '=', accountId)
			.select(eb => [eb.fn.countAll().as('total'), eb.fn.countAll().filterWhere('missingSince', 'is not', null).as('count')])
			.executeTakeFirstOrThrow();
		if (!Number(count)) return false;

		const isMass = Number(count) > normalDeletions && Number(count) > Number(total) / 5;
		const before = isMass ? new Date(start.getTime() - massDeletionDelay.total('milliseconds')) : start;

		const removed = await database
			.deleteFrom('email_remotes')
			.where('accountId', '=', accountId)
			.where('missingSince', '<', before)
			.returning('emailId')
			.execute();

		const emailIds = removed.flatMap(({ emailId }) => emailId ?? []);
		if (emailIds.length)
			await database
				.deleteFrom('emails')
				.where(sql<boolean>`id = ANY(${emailIds}::uuid[])`)
				.execute();
		return !isMass && removed.length < Number(count);
	}

	protected async exceedsLimit(): Promise<boolean> {
		const { user_size } = getConfig('@axium/email').accounts;
		if (!user_size) return false;
		const { used } = await database
			.selectFrom('emails')
			.select(eb => eb.fn.sum('size').as('used'))
			.where('userId', '=', this.account.userId)
			.where('accountId', 'is not', null)
			.executeTakeFirstOrThrow();
		this.isFull = ByteSize.from(used ?? 0) > user_size;
		return this.isFull;
	}

	protected async updateTotal(mailboxes: ListedMailbox[]): Promise<void> {
		const total = mailboxes.reduce((sum, { role, status }) => sum + (role == 'all' ? 0 : (status?.messages ?? 0)), 0);
		const all = mailboxes.find(({ role }) => role == 'all')?.status?.messages ?? 0;
		await database
			.updateTable('email_external_accounts')
			.set({ total: Math.max(total, all) })
			.where('id', '=', this.account.id)
			.execute();
	}

	protected async updateProgress(): Promise<void> {
		await sql`
			UPDATE email_external_accounts SET imported = (
				SELECT count(*) FROM email_locations JOIN email_mailboxes AS mailbox ON mailbox.id = "mailboxId"
				WHERE mailbox."accountId" = email_external_accounts.id AND mailbox.role IS DISTINCT FROM 'all'
			) WHERE id = ${this.account.id}
		`.execute(database);
	}
}

const sessions = new Map<string, AccountSession>();

const problemTitles: Partial<Record<AccountProblem, string>> = {
	login: 'The username or password is no longer accepted',
	certificate: 'The certificate of the server is not trusted',
};

/** Saves why an account doesn't work, returning when to try again. */
async function handleProblem(account: Account, error: unknown): Promise<Date> {
	const problem = problemOf(error);
	const isPermanent = permanentProblems.includes(problem);
	if (problem == 'unknown') io.warn(`email: could not sync account ${account.id}:`, io.errorText(error));
	else io.debug(`email: could not sync account ${account.id}:`, io.errorText(error));

	const { failures } = await database
		.updateTable('email_external_accounts')
		.set(eb => ({ failures: eb('failures', '+', 1), problem: isPermanent || account.failures > 0 ? problem : account.problem }))
		.where('id', '=', account.id)
		.returning('failures')
		.executeTakeFirstOrThrow();

	const title = problemTitles[problem];
	if (title && account.problem != problem && account.synced)
		await notify(account.userId, { title: account.name, body: title, url: '/email/settings', tag: 'email.account:' + account.id });

	const { first, longest } = isPermanent ? reconnectDelays.permanent : reconnectDelays.temporary;
	const delay = Math.min(first.total('milliseconds') * 2 ** Math.min(failures - 1, 20), longest.total('milliseconds'));
	return new Date(Date.now() + delay);
}

/** Whether other accounts are waiting for a connection */
async function hasWaiting(): Promise<boolean> {
	const waiting = await database
		.selectFrom('jobs')
		.select('id')
		.where('kind', '=', accountJobs.name)
		.where('state', '=', 'queued')
		.where('runAt', '<=', sql<Date>`now()`)
		.limit(1)
		.executeTakeFirst();
	return !!waiting;
}

/** Keeps accounts in sync, where each job is one that is connected for as long as possible. */
export const accountJobs = jobs.define('email.account', {
	input: z.object({ accountId: z.uuid() }),
	get concurrency() {
		return getConfig('@axium/email').accounts.max_connections;
	},
	attempts: 1000,
	async run({ accountId }, { signal }) {
		const account = await database.selectFrom('email_external_accounts').selectAll().where('id', '=', accountId).executeTakeFirst();
		if (!account) return;

		const later = () => new Date(Temporal.Now.instant().add(getConfig('@axium/email').accounts.interval).epochMilliseconds);
		if (!features(accountsFeature)) return later();

		let client: ImapFlow | undefined;
		try {
			client = await openIMAP(account.incoming, decrypt(accountId, account.credentials).incoming);
			signal.throwIfAborted();

			const session = new AccountSession(account, client, signal);
			sessions.set(accountId, session);
			await session.run(async () => !features(accountsFeature) || (await hasWaiting()));
			// Other accounts take the connection until it is this one's turn again
			return later();
		} catch (error) {
			signal.throwIfAborted();
			return await handleProblem(account, error);
		} finally {
			sessions.delete(accountId);
			client?.close();
		}
	},
});

async function tell(accountId: string, message: 'changed' | 'check'): Promise<void> {
	await sql`SELECT pg_notify(${channel}, ${message + ':' + accountId})`.execute(database);
}

/** Connects an account, or checks everything in it now if it is connected. */
export async function syncAccount({ id: accountId, userId }: Pick<Account, 'id' | 'userId'>): Promise<void> {
	await accountJobs.enqueue({ accountId }, { key: accountId, userId, replace: true });
	await tell(accountId, 'check');
}

/** Connects an account again after how to do so changed. */
export async function reconnectAccount({ id: accountId, userId }: Pick<Account, 'id' | 'userId'>): Promise<void> {
	await accountJobs.cancel(accountId);
	await accountJobs.enqueue({ accountId }, { key: accountId, userId });
}

/** Sends changes to messages to the servers they are on. Nothing has to wait for this. */
export async function messagesChanged(accountIds: Iterable<string | null>): Promise<void> {
	for (const accountId of new Set(accountIds)) if (accountId) await tell(accountId, 'changed');
}

/** Starts keeping all accounts in sync. */
export async function startAccounts(): Promise<void> {
	await listen(channel, payload => {
		const [message, accountId] = payload.split(':');
		const session = sessions.get(accountId);
		if (message == 'check') session?.checkNow();
		else session?.localChanged();
	});

	const accounts = await database.selectFrom('email_external_accounts').select(['id', 'userId']).execute();
	for (const { id, userId } of accounts) await accountJobs.enqueue({ accountId: id }, { key: id, userId });
}
