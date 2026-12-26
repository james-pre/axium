import { database, type Schema } from '@axium/server/database';
import { sql, type Kysely } from 'kysely';
import type { EmailFolder } from '../../common.js';
import type { Mailbox } from './mailboxes.js';

/** What can be changed on both servers */
export interface MessageState {
	folder: EmailFolder;
	labels: string[];
	read: boolean;
	starred: boolean;
}

export type Flags = Pick<MessageState, 'read' | 'starred'>;

export type Placement = Pick<MessageState, 'folder' | 'labels'>;

/** Folders of messages that are in several mailboxes, starting with the one that is used */
const precedence = ['trash', 'spam', 'drafts', 'inbox', 'archive', 'sent'] as const;

/** Where a message in some mailboxes of the other server is shown */
export function placementOf(mailboxes: Pick<Mailbox, 'role' | 'label'>[]): Placement {
	return {
		folder: precedence.find(folder => mailboxes.some(({ role }) => role == folder)) ?? 'archive',
		labels: [...new Set(mailboxes.flatMap(({ label }) => label ?? []))],
	};
}

/** Labels aren't kept on the other server for messages in these folders */
export function hasNoLabels(folder: EmailFolder): boolean {
	return folder == 'trash' || folder == 'spam';
}

/** Identifies the content of a draft, which has a new message ID each time it is saved */
export const draftVersion = sql<string>`md5(emails."messageId" || coalesce(
	(SELECT string_agg(attachment.id::text, ',' ORDER BY attachment.id) FROM email_attachments AS attachment WHERE attachment."emailId" = emails.id), ''
))`;

/**
 * Applies what changed on the other server to a message.
 * Changes made here that the other server doesn't have yet win over its changes to the same thing.
 * @param flags New flags on the other server
 * @param isMoved Whether the mailboxes that have the message changed
 */
export async function applyRemote(remoteId: string, { flags = {}, isMoved }: { flags?: Partial<Flags>; isMoved: boolean }): Promise<void> {
	await database.transaction().execute(async tx => {
		const remote = await tx.selectFrom('email_remotes').selectAll().where('id', '=', remoteId).forUpdate().executeTakeFirst();
		if (!remote?.emailId) return;

		const email = await tx
			.selectFrom('emails')
			.select(['id', 'folder', 'labels', 'read', 'starred'])
			.where('id', '=', remote.emailId)
			.forUpdate()
			.executeTakeFirstOrThrow();

		const base: MessageState = { ...remote };
		const local: MessageState = { ...email };

		for (const flag of ['read', 'starred'] as const) {
			const value = flags[flag];
			if (value === undefined) continue;
			if (local[flag] == base[flag]) local[flag] = value;
			base[flag] = value;
		}

		if (isMoved) {
			const mailboxes = await tx.selectFrom('email_mailboxes').selectAll().where('accountId', '=', remote.accountId).execute();
			const locations = await tx.selectFrom('email_locations').select('mailboxId').where('remoteId', '=', remoteId).execute();
			if (!locations.length) return;

			const placement = placementOf(mailboxes.filter(({ id }) => locations.some(({ mailboxId }) => mailboxId == id)));

			if (local.folder == base.folder) local.folder = placement.folder;
			base.folder = placement.folder;

			if (!hasNoLabels(placement.folder)) {
				const isShared = (label: string) => mailboxes.some(mailbox => mailbox.label == label);
				const added = placement.labels.filter(label => !base.labels.includes(label));
				const removed = base.labels.filter(label => isShared(label) && !placement.labels.includes(label));
				for (const state of [base, local]) {
					state.labels = [...new Set([...state.labels, ...added])].filter(label => !removed.includes(label));
				}
			}
		}

		const { folder, labels, read, starred } = base;
		await tx.updateTable('email_remotes').set({ folder, labels, read, starred }).where('id', '=', remoteId).execute();

		if (isSame(local, email)) return;
		await tx
			.updateTable('emails')
			.set(local)
			.$if(local.folder != email.folder, query => query.set('moved', sql<Date>`now()`))
			.where('id', '=', email.id)
			.execute();
	});
}

export interface FlagChange {
	uid: number;
	remoteId: string;
	/** Only set if it changed */
	read?: boolean;
	/** Only set if it changed */
	starred?: boolean;
}

/** Applies flags that changed in a mailbox of the other server, following the same rules as {@link applyRemote} */
export async function applyFlags(mailboxId: string, changes: FlagChange[]): Promise<void> {
	if (!changes.length) return;
	const changed = sql`jsonb_to_recordset(${JSON.stringify(changes)}::jsonb) AS changed(uid bigint, "remoteId" uuid, read boolean, starred boolean)`;

	await database.transaction().execute(async tx => {
		await sql`
			UPDATE email_locations AS location SET read = coalesce(changed.read, location.read), starred = coalesce(changed.starred, location.starred)
			FROM ${changed} WHERE location."mailboxId" = ${mailboxId} AND location.uid = changed.uid
		`.execute(tx);
		await sql`
			UPDATE emails SET
				read = CASE WHEN emails.read = remote.read THEN coalesce(changed.read, emails.read) ELSE emails.read END,
				starred = CASE WHEN emails.starred = remote.starred THEN coalesce(changed.starred, emails.starred) ELSE emails.starred END
			FROM ${changed} JOIN email_remotes AS remote ON remote.id = changed."remoteId"
			WHERE emails.id = remote."emailId" AND (
				(emails.read = remote.read AND emails.read != changed.read) OR (emails.starred = remote.starred AND emails.starred != changed.starred)
			)
		`.execute(tx);
		await sql`
			UPDATE email_remotes AS remote SET read = coalesce(changed.read, remote.read), starred = coalesce(changed.starred, remote.starred)
			FROM ${changed} WHERE remote.id = changed."remoteId"
		`.execute(tx);
	});
}

/** Notes what both servers agree on for some messages. */
export async function saveAgreed(messages: { remoteId: string; state: MessageState }[]): Promise<void> {
	if (!messages.length) return;
	const agreed = messages.map(({ remoteId, state }) => ({ id: remoteId, ...state }));
	await sql`
		UPDATE email_remotes AS remote SET folder = agreed.folder, read = agreed.read, starred = agreed.starred,
			labels = ARRAY(SELECT jsonb_array_elements_text(agreed.labels))
		FROM jsonb_to_recordset(${JSON.stringify(agreed)}::jsonb) AS agreed(id uuid, folder text, read boolean, starred boolean, labels jsonb)
		WHERE remote.id = agreed.id
	`.execute(database);
}

function isSame(first: MessageState, second: MessageState): boolean {
	return (
		first.folder == second.folder &&
		first.read == second.read &&
		first.starred == second.starred &&
		!new Set(first.labels).symmetricDifference(new Set(second.labels)).size
	);
}

export interface NewRemote extends Flags {
	digest: Uint8Array<ArrayBuffer>;
	messageId: string | null;
	uid: number;
}

/** Connects a stored message with where it is on the other server. */
export async function addRemote(
	db: Kysely<Schema>,
	emailId: string,
	mailbox: Pick<Mailbox, 'id' | 'accountId' | 'role' | 'label'>,
	{ digest, messageId, uid, read, starred }: NewRemote
): Promise<void> {
	const { id } = await db
		.insertInto('email_remotes')
		.values({ accountId: mailbox.accountId, emailId, digest, messageId, read, starred, ...placementOf([mailbox]) })
		.returning('id')
		.executeTakeFirstOrThrow();

	if (mailbox.role == 'drafts')
		await db
			.updateTable('email_remotes')
			.set({ draft: eb => eb.selectFrom('emails').select(draftVersion.as('draft')).where('emails.id', '=', emailId) })
			.where('id', '=', id)
			.execute();

	await addLocation(db, id, mailbox.id, uid, { read, starred });
}

export async function addLocation(db: Kysely<Schema>, remoteId: string, mailboxId: string, uid: number, flags: Flags): Promise<void> {
	const { read, starred } = flags;
	await db
		.insertInto('email_locations')
		.values({ mailboxId, uid: BigInt(uid), remoteId, read, starred })
		.onConflict(conflict => conflict.columns(['mailboxId', 'uid']).doUpdateSet({ remoteId, read, starred }))
		.execute();
	await db
		.updateTable('email_remotes')
		.set({ missingSince: null })
		.where('id', '=', remoteId)
		.where('missingSince', 'is not', null)
		.execute();
}

export async function removeLocations(db: Kysely<Schema>, mailboxId: string, uids: number[]): Promise<string[]> {
	if (!uids.length) return [];
	const removed = await db
		.deleteFrom('email_locations')
		.where('mailboxId', '=', mailboxId)
		.where(sql<boolean>`uid = ANY(${uids}::bigint[])`)
		.returning('remoteId')
		.execute();
	return removed.map(({ remoteId }) => remoteId);
}

/**
 * Leaves the copy of messages on the other server to be deleted there, before they are deleted here.
 * The copies of accounts that keep deleted messages are left alone, except if `isReplaced` is set.
 */
export async function deleteRemotes(db: Kysely<Schema>, emailIds: string[], isReplaced: boolean = false): Promise<void> {
	if (!emailIds.length) return;
	await db
		.updateTable('email_remotes')
		.set({ emailId: null, isDeleted: true })
		.from('email_external_accounts')
		.whereRef('email_external_accounts.id', '=', 'email_remotes.accountId')
		.$if(!isReplaced, query => query.where('email_external_accounts.keep', '=', false))
		.where(sql<boolean>`email_remotes."emailId" = ANY(${emailIds}::uuid[])`)
		.execute();
}

/** Stops keeping labels that a user deleted in sync, without changing anything on other servers. */
export async function forgetLabels(db: Kysely<Schema>, userId: string, kept: string[]): Promise<void> {
	const accounts = db.selectFrom('email_external_accounts').select('id').where('userId', '=', userId);
	await db
		.updateTable('email_mailboxes')
		.set({ label: null })
		.where('accountId', 'in', accounts)
		.where('label', 'is not', null)
		.where(sql<boolean>`label != ALL(${kept}::text[])`)
		.execute();
	await db
		.updateTable('email_remotes')
		.set({ labels: sql<string[]>`ARRAY(SELECT label FROM unnest(labels) AS label WHERE label = ANY(${kept}::text[]))` })
		.where('accountId', 'in', accounts)
		.where(sql<boolean>`NOT labels <@ ${kept}::text[]`)
		.execute();
}
