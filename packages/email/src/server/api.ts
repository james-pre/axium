import ByteSize from '@james-pre/byte-size';
import type { AsyncResult } from '@axium/core';
import { checkAuthForUser } from '@axium/server/auth';
import { database, type Schema } from '@axium/server/database';
import { error, parseBody, parseSearch, withError } from '@axium/server/requests';
import { addRoute } from '@axium/server/routes';
import { sql, type Expression, type ExpressionBuilder, type SqlBool } from 'kysely';
import * as z from 'zod';
import {
	AttachmentInit,
	EmailBulkChange,
	EmailBulkDelete,
	EmailChangeable,
	emailFolders,
	EmailInit,
	EmailListQuery,
	EmailSettings,
	parseSearch as parseSearchTerms,
	type Email,
	type EmailCounts,
	type EmailFolder,
	type Mailbox,
} from '../common.js';
import { messagesChanged } from './accounts/session.js';
import { deleteRemotes, forgetLabels } from './accounts/state.js';
import { serveAttachment, startUpload } from './attachments.js';
import { contentColumns, summaryColumns, withAttachments } from './db.js';
import { sanitizeHTML } from './html.js';
import { attachmentsChanged, getEmail } from './mailbox.js';
import { requireDelivered, save } from './send.js';

/** Check that the requesting user owns the mailbox a message is in */
async function authEmail(request: Request, id: string) {
	const email = await database
		.selectFrom('emails')
		.select(['id', 'userId', 'folder', 'threadId', 'accountId'])
		.where('id', '=', id)
		.executeTakeFirstOrThrow()
		.catch(withError('Email does not exist', 404));
	return { email, session: await checkAuthForUser(request, email.userId) };
}

async function getSafeEmail(id: string): Promise<Email> {
	return withSafeHTML(await getEmail(id).catch(withError('Could not get email')));
}

function withSafeHTML(email: Email): Email {
	return { ...email, html: email.html && sanitizeHTML(email.html) };
}

function pattern(text: string): string {
	return `%${text.replaceAll(/[\\%_]/g, '\\$&')}%`;
}

/** Matches messages with every term of a search */
function matchesSearch(search: string) {
	const terms = parseSearchTerms(search);

	return (eb: ExpressionBuilder<Schema, 'emails'>): Expression<SqlBool> => {
		const like = (column: 'subject' | 'text', text: string) => eb(column, 'ilike', pattern(text));
		const mailboxLike = (column: 'from' | 'to' | 'cc' | 'bcc', text: string) =>
			sql<boolean>`${eb.ref(column)}::text ilike ${pattern(JSON.stringify(text).slice(1, -1))}`;

		const isRecipient = (text: string) =>
			eb.or([mailboxLike('to', text), mailboxLike('cc', text), mailboxLike('bcc', text), eb('deliveredTo', 'ilike', pattern(text))]);

		return eb.and([
			...terms.words.map(word => eb.or([like('subject', word), like('text', word), mailboxLike('from', word), isRecipient(word)])),
			...terms.from.map(text => mailboxLike('from', text)),
			...terms.to.map(isRecipient),
			...terms.subject.map(text => like('subject', text)),
			...(terms.unread ? [eb('read', '=', false)] : []),
			...(terms.starred ? [eb('starred', '=', true)] : []),
			...(terms.hasAttachment
				? [
						eb.exists(
							eb
								.selectFrom('email_attachments')
								.select('email_attachments.id')
								.whereRef('email_attachments.emailId', '=', 'emails.id')
								.where('email_attachments.inline', '=', false)
						),
					]
				: []),
		]);
	};
}

/** Add the rest of each message's conversation to the latest messages of conversations */
async function withConversations(userId: string, emails: Email[], folder?: EmailFolder, account?: string): Promise<Email[]> {
	if (!emails.length) return emails;

	const messages = await database
		.selectFrom('emails')
		.select(['id', 'threadId', 'folder', 'read', 'from'])
		.where('userId', '=', userId)
		.where(
			'threadId',
			'in',
			emails.map(email => email.threadId)
		)
		.where(isShownFor(account))
		.where(eb => eb.or([eb('folder', 'not in', ['trash', 'spam', 'drafts']), ...(folder ? [eb('folder', '=', folder)] : [])]))
		.orderBy('received', 'asc')
		.execute();

	const threads = Map.groupBy(messages, message => message.threadId);

	return emails.map(email => {
		const thread = threads.get(email.threadId) ?? [];
		return {
			...email,
			conversation: {
				ids: thread.filter(message => !folder || message.folder == folder).map(message => message.id),
				count: thread.length,
				unread: thread.filter(message => !message.read).length,
				senders: [...new Set(thread.map(({ from }) => from.name || from.address))],
			},
		};
	});
}

/** Matches messages by ID, however many there are */
function isAnyOf(ids: string[]) {
	return sql<boolean>`emails.id = ANY(${ids}::uuid[])`;
}

/** Matches messages that are shown together: the ones in an account, or all that aren't in a separate one */
function isShownFor(account?: string | null) {
	return (eb: ExpressionBuilder<Schema, 'emails'>) =>
		account
			? eb('accountId', '=', account)
			: eb.or([
					eb('accountId', 'is', null),
					eb(
						'accountId',
						'not in',
						eb.selectFrom('email_external_accounts').select('email_external_accounts.id').where('separate', '=', true)
					),
				]);
}

/** The account to show messages of together with a message */
async function separateAccount(accountId: string | null): Promise<string | null> {
	if (!accountId) return null;
	const account = await database.selectFrom('email_external_accounts').select('separate').where('id', '=', accountId).executeTakeFirst();
	return account?.separate ? accountId : null;
}

addRoute({
	path: '/api/users/:id/email',
	params: { id: z.uuid() },
	async GET(request, { id: userId }): AsyncResult<'GET', 'users/:id/email'> {
		await checkAuthForUser(request, userId);

		const query = parseSearch(request, EmailListQuery);
		const everywhere = query.starred || query.label || query.search;
		const folder = query.folder ?? (everywhere ? undefined : 'inbox');

		const matching = database
			.selectFrom('emails')
			.where('userId', '=', userId)
			.where(isShownFor(query.account))
			.$if(!!folder, qb => qb.where('folder', '=', folder!))
			.$if(!folder, qb => qb.where('folder', 'not in', ['trash', 'spam']))
			.$if(!!query.starred, qb => qb.where('starred', '=', true))
			.$if(!!query.label, qb => qb.where(sql<boolean>`labels @> ARRAY[${query.label}]::text[]`))
			.$if(!!query.search, qb => qb.where(matchesSearch(query.search!)));

		const emails = await database
			.selectFrom('emails')
			.select(summaryColumns)
			.select(withAttachments)
			.where(
				'id',
				'in',
				query.conversations
					? matching.distinctOn('threadId').select('id').orderBy('threadId').orderBy('received', 'desc')
					: matching.select('id')
			)
			.orderBy('received', 'desc')
			.orderBy('id')
			.limit(query.limit)
			.offset(query.offset)
			.execute()
			.catch(withError('Could not get emails'));

		if (!query.conversations) return emails;
		return await withConversations(userId, emails, folder, query.account).catch(withError('Could not get conversations'));
	},
	async PUT(request, { id: userId }): AsyncResult<'PUT', 'users/:id/email'> {
		const init = await parseBody(request, EmailInit);

		const { user } = await checkAuthForUser(request, userId);

		return withSafeHTML(await save(user, init));
	},
	async PATCH(request, { id: userId }): AsyncResult<'PATCH', 'users/:id/email'> {
		const { ids, changes, addLabels, removeLabels } = await parseBody(request, EmailBulkChange);

		await checkAuthForUser(request, userId);

		if (changes.folder == 'drafts') error(400, 'Messages can not be turned into drafts');

		const labels = sql<string[]>`ARRAY(
			SELECT DISTINCT label FROM unnest(labels || ${addLabels}::text[]) AS label WHERE label <> ALL(${removeLabels}::text[])
		)`;

		await database
			.updateTable('emails')
			.set({ ...changes, labels })
			.$if(!!changes.folder, qb => qb.set('moved', sql<Date>`now()`))
			.where('id', 'in', ids)
			.where('userId', '=', userId)
			.$if(!!changes.folder, qb => qb.where('folder', '!=', 'drafts'))
			.execute()
			.catch(withError('Could not update emails'));

		const emails = await database
			.selectFrom('emails')
			.select(summaryColumns)
			.select(withAttachments)
			.where('id', 'in', ids)
			.where('userId', '=', userId)
			.execute()
			.catch(withError('Could not get emails'));

		await messagesChanged(emails.map(({ accountId }) => accountId));
		return emails;
	},
	async DELETE(request, { id: userId }): AsyncResult<'DELETE', 'users/:id/email'> {
		const { ids, folder, account, forever } = await parseBody(request, EmailBulkDelete);

		await checkAuthForUser(request, userId);

		const emails = await database
			.selectFrom('emails')
			.select(['id', 'folder', 'accountId'])
			.where('userId', '=', userId)
			.$if(!!folder, qb => qb.where('folder', '=', folder!).where(isShownFor(account)))
			.$if(!folder, qb => qb.where('id', 'in', ids.length ? ids : [null!]))
			.execute()
			.catch(withError('Could not get emails'));

		const isPermanent = (email: { folder: EmailFolder }) => forever || !!folder || email.folder == 'trash' || email.folder == 'drafts';
		const permanent = emails.filter(isPermanent).map(email => email.id);
		const trashed = emails.filter(email => !isPermanent(email)).map(email => email.id);

		if (permanent.length) await requireDelivered(permanent);

		await database
			.transaction()
			.execute(async tx => {
				await deleteRemotes(tx, permanent);
				if (permanent.length) await tx.deleteFrom('emails').where(isAnyOf(permanent)).execute();
				if (!trashed.length) return;
				await tx
					.updateTable('emails')
					.set({ folder: 'trash', moved: sql<Date>`now()` })
					.where(isAnyOf(trashed))
					.execute();
			})
			.catch(withError('Could not delete emails'));

		await messagesChanged(emails.map(({ accountId }) => accountId));

		return {};
	},
});

addRoute({
	path: '/api/users/:id/email/counts',
	params: { id: z.uuid() },
	async GET(request, { id: userId }): AsyncResult<'GET', 'users/:id/email/counts'> {
		await checkAuthForUser(request, userId);

		const { account } = parseSearch(request, z.object({ account: z.uuid().optional() }));

		const rows = await database
			.selectFrom('emails')
			.select(eb => ['folder', eb.fn.countAll().as('count')])
			.where('userId', '=', userId)
			.where(isShownFor(account))
			.where(eb => eb.or([eb('read', '=', false), eb('folder', '=', 'drafts')]))
			.groupBy('folder')
			.execute()
			.catch(withError('Could not count emails'));

		const counts = Object.fromEntries(emailFolders.map(folder => [folder, 0])) as EmailCounts;
		for (const { folder, count } of rows) counts[folder] = Number(count);
		return counts;
	},
});

addRoute({
	path: '/api/users/:id/email/addresses',
	params: { id: z.uuid() },
	async GET(request, { id: userId }): AsyncResult<'GET', 'users/:id/email/addresses'> {
		await checkAuthForUser(request, userId);

		const { query } = parseSearch(request, z.object({ query: z.string().min(1).max(255) }));

		const { rows } = await sql<Mailbox>`
			WITH mailboxes AS (
				SELECT jsonb_array_elements("to" || cc || bcc) AS mailbox, 3 AS weight, received FROM emails
				WHERE "userId" = ${userId} AND folder = 'sent'
				UNION ALL
				SELECT "from", 1, received FROM emails
				WHERE "userId" = ${userId} AND folder IN ('inbox', 'archive')
			)
			SELECT (array_agg(mailbox->>'name' ORDER BY received DESC) FILTER (WHERE mailbox->>'name' <> ''))[1] AS name,
				lower(mailbox->>'address') AS address
			FROM mailboxes
			WHERE (mailbox->>'address' ILIKE ${pattern(query)} OR mailbox->>'name' ILIKE ${pattern(query)})
				AND mailbox->>'address' NOT LIKE '%@invalid.invalid'
			GROUP BY lower(mailbox->>'address')
			ORDER BY sum(weight) DESC, max(received) DESC
			LIMIT 8
		`
			.execute(database)
			.catch(withError('Could not search addresses'));

		return rows;
	},
});

const defaultSettings: EmailSettings = { signature: null, trustedSenders: [], labels: [], filters: [] };

async function getSettings(userId: string): Promise<EmailSettings> {
	const settings = await database
		.selectFrom('email_settings')
		.select(['signature', 'trustedSenders', 'labels', 'filters'])
		.where('userId', '=', userId)
		.executeTakeFirst()
		.catch(withError('Could not get email settings'));
	return settings ?? defaultSettings;
}

addRoute({
	path: '/api/users/:id/email/settings',
	params: { id: z.uuid() },
	async GET(request, { id: userId }): AsyncResult<'GET', 'users/:id/email/settings'> {
		await checkAuthForUser(request, userId);
		return await getSettings(userId);
	},
	async PATCH(request, { id: userId }): AsyncResult<'PATCH', 'users/:id/email/settings'> {
		const changes = await parseBody(request, EmailSettings.partial());

		await checkAuthForUser(request, userId);

		const { signature, trustedSenders, labels, filters } = changes;

		const values = {
			signature: signature && JSON.stringify(signature),
			trustedSenders: trustedSenders && [...new Set(trustedSenders.map(address => address.toLowerCase()))],
			labels: labels && JSON.stringify(labels),
			filters: filters && JSON.stringify(filters),
		};

		await database
			.transaction()
			.execute(async tx => {
				await tx
					.insertInto('email_settings')
					.values({ userId, ...values })
					.onConflict(conflict => conflict.column('userId').doUpdateSet({ userId, ...values }))
					.execute();

				if (!labels) return;
				const kept = labels.map(label => label.id);
				await tx
					.updateTable('emails')
					.set({ labels: sql<string[]>`ARRAY(SELECT label FROM unnest(labels) AS label WHERE label = ANY(${kept}::text[]))` })
					.where('userId', '=', userId)
					.where(sql<boolean>`NOT labels <@ ${kept}::text[]`)
					.execute();
				await forgetLabels(tx, userId, kept);
			})
			.catch(withError('Could not save email settings'));

		return await getSettings(userId);
	},
});

const draftOnlyFields = ['to', 'cc', 'bcc', 'subject', 'text', 'content', 'quote', 'from'] as const;

addRoute({
	path: '/api/email/:id',
	params: { id: z.uuid() },
	async GET(request, { id }): AsyncResult<'GET', 'email/:id'> {
		await authEmail(request, id);
		return await getSafeEmail(id);
	},
	async PATCH(request, { id }): AsyncResult<'PATCH', 'email/:id'> {
		const changes = await parseBody(request, EmailChangeable);

		const { email, session } = await authEmail(request, id);
		const changesContent = draftOnlyFields.some(field => field in changes);

		if (email.folder != 'drafts' && changesContent) error(400, 'Only drafts can have their content changed');
		if (changes.folder && (changes.folder == 'drafts') != (email.folder == 'drafts'))
			error(400, 'Messages can not be moved to or from drafts');

		if (changesContent) {
			const draft = await getEmail(id).catch(withError('Could not get draft'));
			const init = EmailInit.parse({ ...draft, from: draft.from.address, ...changes, isDraft: true, draftId: id });
			if ('text' in changes && !('content' in changes)) init.content = null;
			await save(session.user, init);
		}

		const { read, starred, labels, folder } = changes;

		await database
			.updateTable('emails')
			.set({ id, read, starred, labels, folder })
			.$if(!!folder && folder != email.folder, qb => qb.set('moved', sql<Date>`now()`))
			.where('id', '=', id)
			.execute()
			.catch(withError('Could not update email'));

		await messagesChanged([email.accountId]);
		return await getSafeEmail(id);
	},
	async DELETE(request, { id }): AsyncResult<'DELETE', 'email/:id'> {
		const {
			email: { folder, accountId },
		} = await authEmail(request, id);
		const email = await getSafeEmail(id);

		// Deleting moves to trash, and deleting from trash or drafts is permanent
		if (folder != 'trash' && folder != 'drafts') {
			await database
				.updateTable('emails')
				.set({ folder: 'trash', moved: sql<Date>`now()` })
				.where('id', '=', id)
				.execute()
				.catch(withError('Could not delete email'));
			await messagesChanged([accountId]);
			return { ...email, folder: 'trash' };
		}

		await requireDelivered([id]);
		await database
			.transaction()
			.execute(async tx => {
				await deleteRemotes(tx, [id]);
				await tx.deleteFrom('emails').where('id', '=', id).execute();
			})
			.catch(withError('Could not delete email'));
		await messagesChanged([accountId]);
		return email;
	},
});

addRoute({
	path: '/api/email/:id/headers',
	params: { id: z.uuid() },
	async GET(request, { id }): AsyncResult<'GET', 'email/:id/headers'> {
		await authEmail(request, id);
		return await database
			.selectFrom('emails')
			.select('headers')
			.where('id', '=', id)
			.executeTakeFirstOrThrow()
			.catch(withError('Could not get headers'));
	},
});

addRoute({
	path: '/api/email/:id/thread',
	params: { id: z.uuid() },
	async GET(request, { id }): AsyncResult<'GET', 'email/:id/thread'> {
		const { email } = await authEmail(request, id);
		const account = await separateAccount(email.accountId).catch(withError('Could not get account'));

		const thread = await database
			.selectFrom('emails')
			.select(contentColumns)
			.select(withAttachments)
			.where('userId', '=', email.userId)
			.where('threadId', '=', email.threadId)
			.where(isShownFor(account))
			.where(eb => eb.or([eb('folder', 'not in', ['trash', 'spam']), eb('folder', '=', email.folder)]))
			.orderBy('received', 'asc')
			.execute()
			.catch(withError('Could not get thread'));

		return thread.map(withSafeHTML);
	},
});

addRoute({
	path: '/api/email/:id/attachments',
	params: { id: z.uuid() },
	async PUT(request, { id }): AsyncResult<'PUT', 'email/:id/attachments'> {
		const init = await parseBody(request, AttachmentInit);
		const { session } = await authEmail(request, id);
		return await startUpload(id, init, session);
	},
});

addRoute({
	path: '/api/email/:id/attachments/:attachmentId',
	params: { id: z.uuid(), attachmentId: z.uuid() },
	async GET(request, { id, attachmentId }): Promise<Response> {
		await authEmail(request, id);
		return await serveAttachment(id, attachmentId, new URL(request.url).searchParams.has('inline'));
	},
	async DELETE(request, { id, attachmentId }): AsyncResult<'DELETE', 'email/:id/attachments/:attachmentId'> {
		const { email } = await authEmail(request, id);
		if (email.folder != 'drafts') error(400, 'Attachments can only be removed from drafts');

		const attachment = await database
			.deleteFrom('email_attachments')
			.where('id', '=', attachmentId)
			.where('emailId', '=', id)
			.returning(['id', 'emailId', 'filename', 'contentType', 'size', 'contentId', 'inline'])
			.executeTakeFirstOrThrow()
			.catch(withError('Attachment does not exist', 404));
		await attachmentsChanged(id);
		return { ...attachment, size: ByteSize.from(attachment.size) };
	},
});
