import type { RichTextDocument } from '@axium/rich-text';
import type { FromFile as FromSchemaFile } from '@axium/server/db/schema';
import { addObjectType as addSyncObjectType } from '@axium/server/sync';
import { sql, type ColumnType, type ExpressionBuilder, type Generated } from 'kysely';
import { jsonArrayFrom } from 'kysely/helpers/postgres';
import { pick } from 'utilium';
import type schema from '../../db.json';
import type { AccountProblem, Attachment, EmailFolder, Filter, Label, Mailbox, MailServer, Quote, Verification } from '../common.js';
import type { Schema } from '@axium/server/database';

type _DB = FromSchemaFile<typeof schema>;

/** A jsonb column, written as a JSON string since node-postgres treats plain arrays as Postgres arrays */
type JSONColumn<T> = ColumnType<T, string | T, string | T>;
type OptionalJSONColumn<T> = ColumnType<T | null, string | null | undefined, string | null>;

declare module '@axium/server/database' {
	export interface Schema extends Omit<
		_DB,
		'emails' | 'email_settings' | 'email_external_accounts' | 'email_mailboxes' | 'email_remotes'
	> {
		emails: Omit<_DB['emails'], 'from' | 'to' | 'cc' | 'bcc' | 'replyTo' | 'content' | 'quote' | 'verification' | 'folder'> & {
			from: JSONColumn<Mailbox>;
			to: JSONColumn<Mailbox[]>;
			cc: JSONColumn<Mailbox[]>;
			bcc: JSONColumn<Mailbox[]>;
			replyTo: ColumnType<Mailbox[], string | undefined, string>;
			content: OptionalJSONColumn<RichTextDocument>;
			quote: OptionalJSONColumn<Quote>;
			verification: OptionalJSONColumn<Verification>;
			folder: Generated<EmailFolder>;
		};
		email_settings: Omit<_DB['email_settings'], 'signature' | 'labels' | 'filters'> & {
			signature: OptionalJSONColumn<RichTextDocument>;
			labels: ColumnType<Label[], string | undefined, string>;
			filters: ColumnType<Filter[], string | undefined, string>;
		};
		email_external_accounts: Omit<_DB['email_external_accounts'], 'incoming' | 'outgoing' | 'problem'> & {
			incoming: ColumnType<MailServer, string, string>;
			outgoing: OptionalJSONColumn<MailServer>;
			problem: AccountProblem | null | undefined;
		};
		email_mailboxes: Omit<_DB['email_mailboxes'], 'role'> & { role: MailboxRole | null | undefined };
		email_remotes: Omit<_DB['email_remotes'], 'folder'> & { folder: EmailFolder };
	}
}

/** What a mailbox on another server is for, where `all` has every message whether or not it is also in others */
export type MailboxRole = EmailFolder | 'all';

/** The columns needed to list messages, which leave out their content */
export const summaryColumns = [
	'id',
	'userId',
	'accountId',
	'messageId',
	'inReplyTo',
	'references',
	'threadId',
	'from',
	'to',
	'cc',
	'bcc',
	'replyTo',
	'subject',
	'snippet',
	'date',
	'received',
	'folder',
	'read',
	'starred',
	'labels',
	'size',
	'deliveredTo',
	'verification',
] as const;

export const contentColumns = [...summaryColumns, 'text', 'html', 'content', 'quote'] as const;

export function withAttachments(eb: ExpressionBuilder<Schema, 'emails'>) {
	return jsonArrayFrom(
		eb
			.selectFrom('email_attachments')
			.select(['id', 'emailId', 'filename', 'contentType', 'contentId', 'inline', sql<string>`size || 'B'`.as('size')])
			.whereRef('email_attachments.emailId', '=', 'emails.id')
			.orderBy('filename')
	)
		.$castTo<Attachment[]>()
		.as('attachments');
}

addSyncObjectType('emails', {
	columns: [...summaryColumns, 'text'],
	queryAdditions: qb => qb.select(withAttachments),
	parse: email => pick(email, ...summaryColumns, 'text', 'attachments'),
	// Only the newest messages of external accounts are kept on devices
	access: user => eb =>
		eb.and([
			eb('emails.userId', '=', user.id),
			eb.not(
				eb.exists(
					eb
						.selectFrom('email_external_accounts')
						.select('email_external_accounts.id')
						.whereRef('email_external_accounts.id', '=', 'emails.accountId')
						.whereRef('emails.received', '<', 'email_external_accounts.devicesSince')
				)
			),
		]),
});
