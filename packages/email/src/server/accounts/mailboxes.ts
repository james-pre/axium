import { database, type Schema } from '@axium/server/database';
import type { ImapFlow, ListResponse } from 'imapflow';
import * as io from 'ioium/node';
import type { Selectable } from 'kysely';
import { maxLabels, newLabel, type EmailFolder, type Label } from '../../common.js';
import type { MailboxRole } from '../db.js';

export type Mailbox = Selectable<Schema['email_mailboxes']>;

const roles: Record<string, MailboxRole> = {
	'\\Inbox': 'inbox',
	'\\Sent': 'sent',
	'\\Drafts': 'drafts',
	'\\Junk': 'spam',
	'\\Trash': 'trash',
	'\\Archive': 'archive',
	'\\All': 'all',
};

/** The order in which messages are imported */
const importOrder: (MailboxRole | null | undefined)[] = ['inbox', 'drafts', 'sent', 'archive', null, 'spam', 'trash', 'all'];

/** Mailboxes that only show messages which are in others, by the state they have */
const viewFlags = ['\\Flagged', '\\Important'];

/** Names for mailboxes that are created because the other server doesn't have them */
const createdNames: Partial<Record<EmailFolder, string>> = {
	sent: 'Sent',
	drafts: 'Drafts',
	spam: 'Junk',
	trash: 'Trash',
	archive: 'Archive',
};

const maxNameLength = 50;

function isSelectable({ flags }: ListResponse): boolean {
	return !flags.has('\\Noselect') && !flags.has('\\NonExistent');
}

/** The name of a label for a mailbox, which leaves out parents that can't have messages */
function labelName(mailbox: ListResponse, all: ListResponse[], prefix: string): string {
	const { delimiter } = mailbox;
	const parts = mailbox.path.split(delimiter);
	const shown = parts.filter((_, i) => {
		if (i == parts.length - 1) return true;
		const path = parts.slice(0, i + 1).join(delimiter);
		if (path + delimiter == prefix || path.toUpperCase() == 'INBOX') return false;
		const parent = all.find(other => other.path == path);
		return parent && isSelectable(parent);
	});

	while (shown.length > 1 && shown.join('/').length > maxNameLength) shown.shift();
	return shown.join('/').slice(0, maxNameLength).toWellFormed().trim() || mailbox.name.slice(0, maxNameLength);
}

function sameName(first: string, second: string): boolean {
	return first.toLowerCase() == second.toLowerCase();
}

/** The IDs of a user's labels with some names, creating the ones that don't exist */
async function labelsFor(userId: string, names: string[]): Promise<Map<string, string>> {
	return await database.transaction().execute(async tx => {
		await tx
			.insertInto('email_settings')
			.values({ userId })
			.onConflict(conflict => conflict.column('userId').doNothing())
			.execute();
		const { labels } = await tx
			.selectFrom('email_settings')
			.select('labels')
			.where('userId', '=', userId)
			.forUpdate()
			.executeTakeFirstOrThrow();

		const found = new Map<string, string>();
		const added: Label[] = [];

		for (const name of names) {
			let label = [...labels, ...added].find(label => sameName(label.name, name));
			if (!label) {
				if (labels.length + added.length >= maxLabels) continue;
				label = newLabel(name, [...labels, ...added]);
				added.push(label);
			}
			found.set(name, label.id);
		}

		if (added.length)
			await tx
				.updateTable('email_settings')
				.set({ labels: JSON.stringify([...labels, ...added]) })
				.where('userId', '=', userId)
				.execute();
		return found;
	});
}

export type ListedMailbox = Mailbox & Pick<ListResponse, 'status'>;

export interface FoundMailboxes {
	mailboxes: ListedMailbox[];
	/** IDs of the messages on the other server that were in mailboxes which are gone */
	affected: string[];
}

/** Gets the mailboxes on the other server, remembering what each of them is for. */
export async function findMailboxes(client: ImapFlow, { id: accountId, userId }: { id: string; userId: string }): Promise<FoundMailboxes> {
	const all = await client.list({
		statusQuery: { messages: true, uidNext: true, uidValidity: true, unseen: true, highestModseq: true },
	});

	const listed = all.filter(
		mailbox => isSelectable(mailbox) && !viewFlags.some(flag => mailbox.specialUse == flag || mailbox.flags.has(flag))
	);
	if (!listed.length) throw new Error('The server has no mailboxes');

	const known = await database.selectFrom('email_mailboxes').selectAll().where('accountId', '=', accountId).execute();
	const prefix = client.namespace?.prefix ?? '';
	const roleOf = ({ specialUse }: ListResponse) => (specialUse && roles[specialUse]) || null;

	const added: ListResponse[] = [];
	for (const mailbox of listed) {
		const { path, status } = mailbox;
		const previous =
			known.find(other => other.path == path) ??
			// Renamed mailboxes keep their messages
			known.find(
				other =>
					other.uidValidity != null &&
					other.uidValidity == status?.uidValidity &&
					Number(other.uidNext) == status.uidNext &&
					!listed.some(({ path }) => path == other.path)
			);
		if (!previous) {
			added.push(mailbox);
			continue;
		}

		const role = roleOf(mailbox) ?? previous.role;
		if (previous.path == path && previous.role == role) continue;
		const label = role ? null : previous.label;
		await database.updateTable('email_mailboxes').set({ path, role, label }).where('id', '=', previous.id).execute();
		previous.path = path;
	}

	const gone = known.filter(({ path }) => !listed.some(mailbox => mailbox.path == path)).map(({ id }) => id);
	const affected = gone.length
		? await database.selectFrom('email_locations').select('remoteId').distinct().where('mailboxId', 'in', gone).execute()
		: [];
	if (gone.length) await database.deleteFrom('email_mailboxes').where('id', 'in', gone).execute();

	if (added.length) {
		const names = new Map(added.filter(mailbox => !roleOf(mailbox)).map(mailbox => [mailbox.path, labelName(mailbox, all, prefix)]));
		const labels = names.size ? await labelsFor(userId, [...new Set(names.values())]) : new Map<string, string>();

		await database
			.insertInto('email_mailboxes')
			.values(
				added.map(mailbox => ({
					accountId,
					path: mailbox.path,
					role: roleOf(mailbox),
					label: labels.get(names.get(mailbox.path)!) ?? null,
				}))
			)
			.execute();
	}

	const mailboxes = await database.selectFrom('email_mailboxes').selectAll().where('accountId', '=', accountId).execute();

	return {
		mailboxes: mailboxes
			.map(mailbox => ({ ...mailbox, status: listed.find(({ path }) => path == mailbox.path)?.status }))
			.sort((first, second) => importOrder.indexOf(first.role) - importOrder.indexOf(second.role)),
		affected: affected.map(({ remoteId }) => remoteId),
	};
}

/** Creates a mailbox, trying parents that can't have messages themselves if the server doesn't allow it elsewhere. */
async function createMailbox(client: ImapFlow, name: string): Promise<string | null> {
	const listed = await client.list();
	const existing = listed.find(mailbox => isSelectable(mailbox) && sameName(mailbox.path, name));
	if (existing) return existing.path;

	const parents = listed
		.filter(mailbox => !isSelectable(mailbox))
		.sort((first, second) => Number(/label|tag/i.test(second.name)) - Number(/label|tag/i.test(first.name)));

	for (const path of [name, ...parents.map(parent => parent.path + parent.delimiter + name)]) {
		try {
			return (await client.mailboxCreate(path)).path;
		} catch (error) {
			if (!client.usable) throw error;
			io.debug('email: could not create a mailbox:', io.errorText(error));
		}
	}
	return null;
}

async function addMailbox(accountId: string, path: string, use: { role: EmailFolder } | { label: string }): Promise<Mailbox> {
	return await database
		.insertInto('email_mailboxes')
		.values({ accountId, path, ...use })
		.onConflict(conflict => conflict.columns(['accountId', 'path']).doUpdateSet(use))
		.returningAll()
		.executeTakeFirstOrThrow();
}

/** Creates the mailbox for a folder that the other server doesn't have. */
export async function createFolder(client: ImapFlow, accountId: string, folder: EmailFolder): Promise<Mailbox | null> {
	const name = createdNames[folder];
	const path = name && (await createMailbox(client, name));
	return path ? await addMailbox(accountId, path, { role: folder }) : null;
}

/** Creates the mailbox for a label that the other server doesn't have. */
export async function createLabel(
	client: ImapFlow,
	{ id: accountId, userId }: { id: string; userId: string },
	labelId: string
): Promise<Mailbox | null> {
	const settings = await database.selectFrom('email_settings').select('labels').where('userId', '=', userId).executeTakeFirst();
	const label = settings?.labels.find(label => label.id == labelId);
	const path = label && (await createMailbox(client, label.name));
	return path ? await addMailbox(accountId, path, { label: labelId }) : null;
}
