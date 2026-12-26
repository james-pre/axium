import { database } from '@axium/server/database';
import type { CopyResponseObject, ImapFlow } from 'imapflow';
import { sql } from 'kysely';
import type { EmailFolder } from '../../common.js';
import { createFolder, createLabel, type Mailbox } from './mailboxes.js';
import { addLocation, hasNoLabels, removeLocations, saveAgreed, type MessageState } from './state.js';

interface Location {
	mailbox: Mailbox;
	uid: number;
	read: boolean;
	starred: boolean;
}

interface ChangedMessage {
	remoteId: string;
	/** What both servers last agreed on */
	base: MessageState;
	/** What the message is like here */
	local: MessageState;
	locations: Location[];
}

type Action = { kind: 'flag'; flag: 'read' | 'starred'; value: boolean } | { kind: 'copy' | 'move'; target: Mailbox } | { kind: 'delete' };

type Step = Action & { remoteId: string; from: Location };

/** The order in which steps run, so that copies are made while the originals still exist */
const stepOrder = ['flag', 'copy', 'move', 'delete'] as const;

const flagNames = { read: '\\Seen', starred: '\\Flagged' } as const;

/** How many messages are changed at once */
const batchSize = 200;

/** How often the other server can refuse a change before it is only kept here */
const maxFailures = 3;

/** Sends changes that were made here to the other server. */
export class ChangeSender {
	/** How often changing a message was refused, by its ID there */
	protected readonly failures = new Map<string, number>();

	/** Messages with refused changes, which aren't tried again right away */
	protected readonly skipped = new Set<string>();

	/** Mailboxes whose messages have to be compared again */
	public readonly outdated = new Set<string>();

	/** Whether changes were given up on */
	public hasRefused = false;

	public constructor(
		protected readonly client: ImapFlow,
		protected readonly account: { id: string; userId: string }
	) {}

	protected async mailboxes(): Promise<Mailbox[]> {
		return await database.selectFrom('email_mailboxes').selectAll().where('accountId', '=', this.account.id).execute();
	}

	protected async locationsOf(remoteIds: string[], mailboxes: Mailbox[]): Promise<Map<string, Location[]>> {
		const locations = await database
			.selectFrom('email_locations')
			.selectAll()
			.where(sql<boolean>`"remoteId" = ANY(${remoteIds}::uuid[])`)
			.execute();

		const found = new Map<string, Location[]>(remoteIds.map(id => [id, []]));
		for (const { remoteId, mailboxId, uid, read, starred } of locations) {
			const mailbox = mailboxes.find(({ id }) => id == mailboxId)!;
			found.get(remoteId)!.push({ mailbox, uid: Number(uid), read, starred });
		}
		return found;
	}

	protected async changed(mailboxes: Mailbox[]): Promise<ChangedMessage[]> {
		const rows = await database
			.selectFrom('email_remotes as remote')
			.innerJoin('emails', 'emails.id', 'remote.emailId')
			.select([
				'remote.id',
				'remote.folder as baseFolder',
				'remote.labels as baseLabels',
				'remote.read as baseRead',
				'remote.starred as baseStarred',
				'emails.folder',
				'emails.labels',
				'emails.read',
				'emails.starred',
			])
			.where('remote.accountId', '=', this.account.id)
			.where('remote.missingSince', 'is', null)
			.where(
				sql<boolean>`(emails.folder != remote.folder OR emails.read != remote.read OR emails.starred != remote.starred
					OR NOT (emails.labels @> remote.labels AND emails.labels <@ remote.labels))`
			)
			.$if(this.skipped.size > 0, query => query.where(sql<boolean>`remote.id != ALL(${[...this.skipped]}::uuid[])`))
			.limit(1000)
			.execute();

		const locations = await this.locationsOf(
			rows.map(({ id }) => id),
			mailboxes
		);

		return rows.map(({ id, folder, labels, read, starred, baseFolder, baseLabels, baseRead, baseStarred }) => ({
			remoteId: id,
			base: { folder: baseFolder, labels: baseLabels, read: baseRead, starred: baseStarred },
			local: { folder, labels, read, starred },
			locations: locations.get(id)!,
		}));
	}

	/** Creates the mailboxes that some changes need. */
	protected async createMissing(messages: ChangedMessage[], mailboxes: Mailbox[]): Promise<void> {
		const isAvailable = (folder: EmailFolder) => mailboxes.some(({ role }) => role == folder || (folder == 'archive' && role == 'all'));

		const folders = messages.flatMap(({ base, local }): EmailFolder[] => {
			if (base.folder != local.folder) return [local.folder];
			// A message that loses its last label has to be somewhere
			return added(local, base).length ? ['archive'] : [];
		});

		for (const folder of new Set(folders)) {
			if (isAvailable(folder)) continue;
			const created = await createFolder(this.client, this.account.id, folder);
			if (created) mailboxes.push(created);
		}

		const labels = new Set(messages.flatMap(({ base, local }) => (hasNoLabels(local.folder) ? [] : added(base, local))));
		for (const label of labels) {
			if (mailboxes.some(mailbox => mailbox.label == label)) continue;
			const created = await createLabel(this.client, this.account, label);
			if (created) mailboxes.push(created);
		}
	}

	/** Sends every change, returning whether there were any. */
	public async send(): Promise<boolean> {
		this.skipped.clear();
		let hasChanged = await this.deleteMessages();

		for (;;) {
			const mailboxes = await this.mailboxes();
			const messages = await this.changed(mailboxes);
			if (!messages.length) return hasChanged;
			hasChanged = true;

			await this.createMissing(messages, mailboxes);
			const refused = await this.run(messages.flatMap(message => plan(message, mailboxes)));

			const finished = messages.filter(({ remoteId }) => !refused.has(remoteId) || this.giveUp(remoteId));
			await saveAgreed(finished.map(({ remoteId, local }) => ({ remoteId, state: local })));
		}
	}

	/** Counts a refused change, returning whether to stop trying. */
	protected giveUp(remoteId: string): boolean {
		const failures = (this.failures.get(remoteId) ?? 0) + 1;
		if (failures < maxFailures) {
			this.failures.set(remoteId, failures);
			this.skipped.add(remoteId);
			return false;
		}
		this.failures.delete(remoteId);
		this.hasRefused = true;
		return true;
	}

	/** Runs steps in batches, returning the IDs of messages for which one was refused. */
	protected async run(steps: Step[]): Promise<Set<string>> {
		const refused = new Set<string>();

		for (const kind of stepOrder) {
			const groups = Object.values(
				Object.groupBy(
					steps.filter(step => step.kind == kind),
					step =>
						JSON.stringify([
							step.from.mailbox.id,
							step.kind == 'flag' ? [step.flag, step.value] : 'target' in step && step.target.id,
						])
				)
			);

			for (const group of groups) {
				for (let start = 0; start < group!.length; start += batchSize) {
					const batch = group!.slice(start, start + batchSize).filter(({ remoteId }) => !refused.has(remoteId));
					if (!batch.length) continue;
					const failed = await this.runBatch(batch);
					if (!failed.length) continue;
					this.outdated.add(batch[0].from.mailbox.id);
					for (const { remoteId } of failed) refused.add(remoteId);
				}
			}
		}

		return refused;
	}

	/** Runs the same step for some messages in the same mailbox, returning the ones it did not work for. */
	protected async runBatch(batch: Step[]): Promise<Step[]> {
		const { client } = this;
		const [step] = batch;
		const { mailbox } = step.from;
		const uids = [...new Set(batch.map(({ from }) => from.uid))];
		const range = uids.join(',');

		const lock = await client.getMailboxLock(mailbox.path);
		try {
			switch (step.kind) {
				case 'flag': {
					const flags = [flagNames[step.flag]];
					const options = { uid: true, silent: true };
					const accepted = step.value
						? await client.messageFlagsAdd(range, flags, options)
						: await client.messageFlagsRemove(range, flags, options);
					if (!accepted) return batch;
					await database
						.updateTable('email_locations')
						.set({ [step.flag]: step.value })
						.where('mailboxId', '=', mailbox.id)
						.where(sql<boolean>`uid = ANY(${uids}::bigint[])`)
						.execute();
					return [];
				}
				case 'copy': {
					const copied = await client.messageCopy(range, step.target.path, { uid: true });
					if (!copied) return batch;
					return await this.addCopies(batch, step.target, copied);
				}
				case 'move': {
					const moved = await client.messageMove(range, step.target.path, { uid: true });
					if (!moved) return batch;
					await removeLocations(database, mailbox.id, uids);
					return await this.addCopies(batch, step.target, moved);
				}
				case 'delete': {
					if (!(await client.messageDelete(range, { uid: true }))) return batch;
					await removeLocations(database, mailbox.id, uids);
					return [];
				}
			}
		} finally {
			lock.release();
		}
	}

	/** Notes where messages were copied, returning the ones that were not because they are no longer in the original mailbox. */
	protected async addCopies(batch: Step[], target: Mailbox, { uidMap, uidValidity }: CopyResponseObject): Promise<Step[]> {
		if (!this.client.capabilities.has('UIDPLUS') || (uidMap && target.uidValidity != null && uidValidity != target.uidValidity)) {
			this.outdated.add(target.id);
			return [];
		}

		const missing: Step[] = [];
		for (const step of batch) {
			const uid = uidMap?.get(step.from.uid);
			if (uid) await addLocation(database, step.remoteId, target.id, uid, step.from);
			else missing.push(step);
		}
		return missing;
	}

	/** Deletes messages on the other server that were deleted forever here, returning whether there were any. */
	protected async deleteMessages(): Promise<boolean> {
		const deleted = await database
			.selectFrom('email_remotes')
			.select('id')
			.where('accountId', '=', this.account.id)
			.where('isDeleted', '=', true)
			.where('emailId', 'is', null)
			.execute();
		const remoteIds = deleted.map(({ id }) => id);
		if (!remoteIds.length) return false;

		const mailboxes = await this.mailboxes();
		const all = mailboxes.some(({ role }) => role == 'all');
		const trash = mailboxes.find(({ role }) => role == 'trash');

		// Servers that keep every message in another mailbox only delete the ones in trash
		if (all && trash) {
			const locations = await this.locationsOf(remoteIds, mailboxes);
			const steps = locations.entries().flatMap(([remoteId, found]) => leaveFor(remoteId, found, trash));
			await this.run(steps.toArray());
		}

		const locations = await this.locationsOf(remoteIds, mailboxes);
		const steps = locations.entries().flatMap(([remoteId, found]) => {
			const real = found.filter(({ mailbox }) => mailbox.role != 'all');
			return (all ? real : found).map(from => ({ kind: 'delete' as const, remoteId, from }));
		});
		const refused = await this.run(steps.toArray());

		const finished = remoteIds.filter(id => !refused.has(id) || this.giveUp(id));
		await database
			.updateTable('email_remotes')
			.set({ isDeleted: false })
			.where(sql<boolean>`id = ANY(${finished}::uuid[])`)
			.execute();
		return true;
	}
}

/** The labels that only the second state has */
function added({ labels: base }: MessageState, { labels: local }: MessageState): string[] {
	return local.filter(label => !base.includes(label));
}

/** Steps that leave a message only in one mailbox */
function leaveFor(remoteId: string, locations: Location[], target: Mailbox): Step[] {
	const others = locations.filter(({ mailbox }) => mailbox.id != target.id && mailbox.role != 'all');
	if (locations.some(({ mailbox }) => mailbox.id == target.id)) return others.map(from => ({ kind: 'delete', remoteId, from }));

	const [first, ...rest] = others.length ? others : locations;
	if (!first) return [];
	return [{ kind: 'move', remoteId, from: first, target }, ...rest.map(from => ({ kind: 'delete' as const, remoteId, from }))];
}

/** The steps that make a message on the other server like it is here */
export function plan({ remoteId, base, local, locations }: ChangedMessage, mailboxes: Mailbox[]): Step[] {
	if (!locations.length) return [];

	const steps: Step[] = [];
	const real = locations.filter(({ mailbox }) => mailbox.role != 'all');

	for (const flag of ['read', 'starred'] as const) {
		if (local[flag] == base[flag]) continue;
		for (const from of real.length ? real : locations) {
			if (from[flag] == local[flag]) continue;
			steps.push({ kind: 'flag', remoteId, from, flag, value: local[flag] });
			from[flag] = local[flag];
		}
	}

	const isMoved = local.folder != base.folder;
	const forFolder = (folder: EmailFolder) => mailboxes.find(({ role }) => role == folder);
	const archive = forFolder('archive') ?? mailboxes.find(({ role }) => role == 'all');
	const target = isMoved ? (local.folder == 'archive' ? archive : forFolder(local.folder)) : undefined;

	if (hasNoLabels(local.folder)) return target ? [...steps, ...leaveFor(remoteId, locations, target)] : steps;

	const wasHidden = hasNoLabels(base.folder);
	const wanted = (wasHidden ? local.labels : added(base, local)).flatMap(
		label => mailboxes.find(mailbox => mailbox.label == label) ?? []
	);
	const copies = wanted.filter(mailbox => !locations.some(location => location.mailbox.id == mailbox.id));

	const unlabeled = real.filter(
		({ mailbox }) => mailbox.label && base.labels.includes(mailbox.label) && !local.labels.includes(mailbox.label)
	);

	const inFolders = target ? real.filter(({ mailbox }) => mailbox.role && mailbox.id != target.id) : [];
	const left = inFolders.filter(({ mailbox }) => mailbox.role != 'sent' || inFolders.length == 1);

	const leaving = [...left, ...unlabeled];
	const isInTarget = !!target && locations.some(({ mailbox }) => mailbox.id == target.id);
	const [original] = real.length ? real : locations;

	for (const mailbox of copies) steps.push({ kind: 'copy', remoteId, from: original, target: mailbox });

	if (target && !isInTarget) {
		const mover = left.shift();
		if (mover) {
			steps.push({ kind: 'move', remoteId, from: mover, target });
			leaving.shift();
		} else steps.push({ kind: 'copy', remoteId, from: original, target });
	}

	const remains = !!target || copies.length > 0 || locations.length > leaving.length;
	if (!remains && leaving.length) {
		const last = leaving.shift()!;
		if (archive) steps.push({ kind: 'move', remoteId, from: last, target: archive });
	}
	for (const from of leaving) steps.push({ kind: 'delete', remoteId, from });

	return steps;
}
