import type { RichTextDocument } from '@axium/rich-text';
import type { FromFile as FromSchemaFile } from '@axium/server/db/schema';
import { addObjectType as addSyncObjectType } from '@axium/server/sync';
import type { ColumnType, ExpressionBuilder, Generated } from 'kysely';
import { jsonArrayFrom } from 'kysely/helpers/postgres';
import { pick } from 'utilium';
import type schema from '../../db.json';
import type { Attachment, EmailFolder, Filter, Label, Mailbox, Quote, Verification } from '../common.js';
import type { Schema } from '@axium/server/database';

type _DB = FromSchemaFile<typeof schema>;

/** A jsonb column, written as a JSON string since node-postgres treats plain arrays as Postgres arrays */
type JSONColumn<T> = ColumnType<T, string | T, string | T>;
type OptionalJSONColumn<T> = ColumnType<T | null, string | null | undefined, string | null>;

declare module '@axium/server/database' {
	export interface Schema extends Omit<_DB, 'emails' | 'email_settings'> {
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
	}
}

/** The columns needed to list messages, which leave out their content */
export const summaryColumns = [
	'id',
	'userId',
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
			.select(['id', 'emailId', 'filename', 'contentType', 'size', 'contentId', 'inline'])
			.whereRef('email_attachments.emailId', '=', 'emails.id')
			.orderBy('filename')
	)
		.$castTo<Attachment[]>()
		.as('attachments');
}

addSyncObjectType('emails', {
	queryAdditions: qb => qb.select(withAttachments),
	parse: email => pick(email, ...summaryColumns, 'text', 'attachments'),
});
