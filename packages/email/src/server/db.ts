import { RichTextDocument } from '@axium/rich-text';
import { bindColumns, json, type WithColumns } from '@axium/server/db/columns';
import type { FromFile as FromSchemaFile } from '@axium/server/db/schema';
import { addObjectType as addSyncObjectType } from '@axium/server/sync';
import byteSize from '@james-pre/byte-size/zod';
import type { ExpressionBuilder } from 'kysely';
import { jsonArrayFrom } from 'kysely/helpers/postgres';
import { pick } from 'utilium';
import * as z from 'zod';
import type schema from '../../db.json';
import * as common from '../common.js';
import type { Schema } from '@axium/server/database';

const { shape } = common.Email;

const columns = {
	emails: {
		from: json(shape.from),
		to: json(shape.to),
		cc: json(shape.cc),
		bcc: json(shape.bcc),
		replyTo: json(shape.replyTo),
		content: json(RichTextDocument),
		quote: json(common.Quote),
		verification: json(common.Verification),
		folder: common.EmailFolder,
	},
	email_attachments: { size: byteSize() },
	email_settings: {
		signature: json(RichTextDocument),
		labels: json(common.EmailSettings.shape.labels),
		filters: json(common.EmailSettings.shape.filters),
	},
	email_external_accounts: {
		incoming: json(common.MailServer),
		outgoing: json(common.MailServer),
		problem: common.AccountProblem,
	},
	email_mailboxes: { role: z.literal([...common.emailFolders, 'all']) },
	email_remotes: { folder: common.EmailFolder },
};

bindColumns(columns);

declare module '@axium/server/database' {
	export interface Schema extends WithColumns<FromSchemaFile<typeof schema>, typeof columns> {}
}

/** What a mailbox on another server is for, where `all` has every message whether or not it is also in others */
export type MailboxRole = common.EmailFolder | 'all';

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
			.select(['id', 'emailId', 'filename', 'contentType', 'contentId', 'inline', 'email_attachments.size'])
			.whereRef('email_attachments.emailId', '=', 'emails.id')
			.orderBy('filename')
	).as('attachments');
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
