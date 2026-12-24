import { serverConfigs } from '@axium/core';
import { $API } from '@axium/core/api';
import { Color } from '@axium/core/color';
import type {} from '@axium/core/plugins';
import { addServerToClient } from '@axium/core/socket';
import { UploadConfig } from '@axium/core/uploads';
import { RichTextDocument, toEmailText, type RichTextNode } from '@axium/rich-text';
import * as locales from '@james-pre/locales';
import * as zt from '@james-pre/zod-temporal';
import * as z from 'zod';

/** A single address in a message header, e.g. `"James" <james@example.com>` */
export const Mailbox = z.object({
	name: z.string().max(255).nullish(),
	address: z.email().max(255),
});
export interface Mailbox extends z.infer<typeof Mailbox> {}

export const emailFolders = ['inbox', 'sent', 'drafts', 'spam', 'trash', 'archive'] as const;

export const EmailFolder = z.literal(emailFolders);
export type EmailFolder = z.infer<typeof EmailFolder>;

export const Attachment = z.object({
	id: z.uuid(),
	emailId: z.uuid(),
	filename: z.string().max(255),
	contentType: z.string().max(255),
	size: z.coerce.bigint().nonnegative(),
	/** Identifies an attachment shown in the body, which refers to it as `cid:<contentId>` */
	contentId: z.string().max(998).nullish(),
	/** Whether the attachment is part of the body instead of being listed */
	inline: z.boolean(),
});
export interface Attachment extends z.infer<typeof Attachment> {}

export const AttachmentInit = z.object({
	/** Lets clients refer to an attachment before it is uploaded */
	id: z.uuid().optional(),
	...Attachment.pick({ contentType: true, contentId: true }).shape,
	filename: z.string().nonempty().max(255),
	size: z.int().positive(),
	inline: z.boolean().default(false),
});
export interface AttachmentInit extends z.input<typeof AttachmentInit> {}

/** An accepted attachment, whose content is then uploaded in chunks */
export const AttachmentUpload = z.object({
	token: z.string(),
	/** Maximum size of a chunk in MB */
	max_transfer_size: z.number().positive(),
});
export interface AttachmentUpload extends z.infer<typeof AttachmentUpload> {}

/** An earlier message included below the new content */
export const Quote = z.object({
	emailId: z.uuid(),
	kind: z.literal(['reply', 'forward']),
	/** Shown above the quoted message, e.g. who wrote it and when */
	introduction: z.string().max(10_000),
});
export interface Quote extends z.infer<typeof Quote> {}

/** What a user can change while composing */
const composed = {
	to: Mailbox.array().max(100),
	cc: Mailbox.array().max(100),
	bcc: Mailbox.array().max(100),
	subject: z.string().max(998),
	/** Plain text, which is ignored if there is rich text content */
	text: z.string().max(1_000_000).nullish(),
	content: RichTextDocument.nullish(),
	quote: Quote.nullish(),
};

/** Files in storage that are copied to a draft */
export const AttachFiles = z.object({ items: z.uuid().array().min(1).max(50) });
export interface AttachFiles extends z.infer<typeof AttachFiles> {}

export const SaveToFiles = z.object({
	/** The folder to copy the attachment to, or the top level if not set */
	parentId: z.uuid().nullish(),
});
export interface SaveToFiles extends z.infer<typeof SaveToFiles> {}

/** The type of nodes in composed content that show an inline attachment */
export const inlineImageType = 'email-image';

export const InlineImage = z.object({
	/** The draft that the attachment is part of */
	emailId: z.uuid(),
	attachmentId: z.uuid(),
	contentId: z.string().max(998),
	name: z.string().max(255),
	/** Shown width in pixels */
	width: z.int().positive().max(2000).nullish(),
});
export interface InlineImage extends z.infer<typeof InlineImage> {}

/** The inline attachment that a node in composed content shows */
export function inlineImage(node: RichTextNode): InlineImage | undefined {
	return InlineImage.safeParse(node.attrs?.data).data;
}

/** The plain text of composed content */
export function contentText(content: RichTextDocument): string {
	return toEmailText(content, {
		nodes: {
			[inlineImageType](node) {
				const image = inlineImage(node);
				return image ? `[${image.name}]` : '';
			},
		},
	});
}

/** The text of a draft, without the message it quotes */
export function draftText({ content, text }: { content?: RichTextDocument | null; text?: string | null }): string {
	return content ? contentText(content) : (text ?? '');
}

/** The body of a message being composed (sent or saved as a draft) */
export const EmailInit = z.object({
	...composed,
	/** Chosen by the client. Saving with the ID of a draft updates it, and a message is only sent once. */
	id: z.uuid().optional(),
	to: composed.to.default([]),
	cc: composed.cc.default([]),
	bcc: composed.bcc.default([]),
	subject: composed.subject.default(''),
	/** The sender's address, which only admins can choose freely */
	from: z.email().max(255).nullish(),
	inReplyTo: z.string().max(998).nullish(),
	/** Save as a draft instead of sending */
	isDraft: z.boolean().default(false),
	/** The ID of the previously saved draft that is sent or updated */
	draftId: z.uuid().nullish(),
	/** A message whose listed attachments are copied to a new draft */
	attachmentsFrom: z.uuid().nullish(),
});
export interface EmailInit extends z.infer<typeof EmailInit> {}

const checkResults = ['pass', 'fail', 'softfail', 'neutral', 'none', 'policy', 'temperror', 'permerror'] as const;

export const CheckResult = z.literal(checkResults).catch('none');
export type CheckResult = z.infer<typeof CheckResult>;

/** How the sender of a received message was checked */
export const Verification = z.object({
	/**
	 * Whether the message really came from the domain in its From header.
	 * - `none`: the domain doesn't publish what is needed to tell
	 * - `error`: the check could not be completed
	 */
	result: z.literal(['pass', 'fail', 'none', 'error']),
	/** What the domain asks receivers to do with messages that fail */
	policy: z.literal(['none', 'quarantine', 'reject']).nullish(),
	spf: z.object({ result: CheckResult, domain: z.string().nullish() }).nullish(),
	dkim: z.object({ result: CheckResult, domain: z.string().nullish() }).array(),
	dmarc: CheckResult.nullish(),
	arc: CheckResult.nullish(),
});
export interface Verification extends z.infer<typeof Verification> {}

export const Email = z.object({
	id: z.uuid(),
	userId: z.uuid(),
	messageId: z.string().max(998),
	inReplyTo: z.string().max(998).nullish(),
	references: z.string().array(),
	threadId: z.uuid(),
	from: Mailbox,
	to: Mailbox.array(),
	cc: Mailbox.array(),
	bcc: Mailbox.array(),
	replyTo: Mailbox.array(),
	subject: z.string(),
	snippet: z.string().nullish(),
	text: z.string().nullish(),
	/** Sanitized. Not included when listing messages, like `text` and `content`. */
	html: z.string().nullish(),
	/** What was composed, for drafts and sent messages */
	content: RichTextDocument.nullish(),
	quote: Quote.nullish(),
	/** Not set for messages from this server */
	verification: Verification.nullish(),
	/** The recipient address that a received message was delivered for */
	deliveredTo: z.string().nullish(),
	/** From the Date header */
	date: z.coerce.date(),
	/** When the message was stored */
	received: z.coerce.date(),
	folder: EmailFolder,
	read: z.boolean(),
	starred: z.boolean(),
	labels: z.string().array(),
	/** Size of the raw message in bytes */
	size: z.int().nonnegative(),
	attachments: Attachment.array(),
	/** The rest of the conversation, when listing conversations */
	conversation: z
		.object({
			/** The messages in the listed folder */
			ids: z.uuid().array(),
			count: z.int().nonnegative(),
			unread: z.int().nonnegative(),
			/** Names or addresses of who wrote the messages, oldest first */
			senders: z.string().array(),
		})
		.optional(),
});
export interface Email extends z.infer<typeof Email> {}

/** Flag and draft changes */
export const EmailChangeable = z
	.object({
		folder: EmailFolder,
		read: z.boolean(),
		starred: z.boolean(),
		/** Label IDs */
		labels: z.uuid().array().max(200),
		// these can only be changed on drafts
		...composed,
		from: z.email().max(255),
	})
	.partial();
export interface EmailChangeable extends z.infer<typeof EmailChangeable> {}

export const EmailBulkChange = z.object({
	ids: z.uuid().array().min(1).max(500),
	changes: EmailChangeable.pick({ folder: true, read: true, starred: true }),
	addLabels: z.uuid().array().max(200).default([]),
	removeLabels: z.uuid().array().max(200).default([]),
});
export interface EmailBulkChange extends z.infer<typeof EmailBulkChange> {}

export const EmailListQuery = z.object({
	folder: EmailFolder.optional(),
	starred: z.boolean().optional(),
	label: z.uuid().optional(),
	/** List the latest message of each conversation */
	conversations: z.boolean().default(false),
	/** Words that must all appear, or filters like `from:name`, `to:name`, `subject:word`, `has:attachment`, `is:unread` */
	search: z.string().max(500).optional(),
	limit: z.int().min(1).max(200).default(50),
	offset: z.int().nonnegative().default(0),
});
export interface EmailListQuery extends z.infer<typeof EmailListQuery> {}

export const EmailBulkDelete = z.object({
	ids: z.uuid().array().max(500).default([]),
	/** Permanently delete everything in this folder instead */
	folder: z.literal(['trash', 'spam']).optional(),
	/** Permanently delete the messages wherever they are, instead of moving the ones outside of trash there */
	forever: z.boolean().default(false),
});
export interface EmailBulkDelete extends z.input<typeof EmailBulkDelete> {}

export interface SearchTerms {
	words: string[];
	from: string[];
	to: string[];
	subject: string[];
	hasAttachment: boolean;
	unread: boolean;
	starred: boolean;
}

/** Split a search into words and filters, where quotes keep words together. */
export function parseSearch(search: string): SearchTerms {
	const terms: SearchTerms = { words: [], from: [], to: [], subject: [], hasAttachment: false, unread: false, starred: false };

	for (const [, filter, quoted, plain] of search.matchAll(/(?:(from|to|subject|has|is):)?(?:"([^"]*)"|(\S+))/gi)) {
		const value = (quoted ?? plain).replaceAll('"', '').trim();
		if (!value) continue;
		const name = filter?.toLowerCase();

		if (name == 'from' || name == 'to' || name == 'subject') terms[name].push(value);
		else if (name == 'has' && value == 'attachment') terms.hasAttachment = true;
		else if (name == 'is' && value == 'unread') terms.unread = true;
		else if (name == 'is' && value == 'starred') terms.starred = true;
		else terms.words.push(filter ? `${filter}:${value}` : value);
	}

	return terms;
}

/** How many messages in each folder are unread, or saved for drafts */
export const EmailCounts = z.record(EmailFolder, z.int().nonnegative());
export type EmailCounts = z.infer<typeof EmailCounts>;

export const Label = z.object({
	id: z.uuid(),
	name: z.string().trim().nonempty().max(50),
	color: Color,
});
export interface Label extends z.infer<typeof Label> {}

/** Changes received messages that match every condition that is set */
export const Filter = z.object({
	id: z.uuid(),
	from: z.string().trim().max(255).optional(),
	/** Matches any recipient, or the address the message was delivered to */
	to: z.string().trim().max(255).optional(),
	subject: z.string().trim().max(255).optional(),
	/** Words the message has to include */
	words: z.string().trim().max(255).optional(),
	hasAttachment: z.boolean().optional(),
	folder: z.literal(['archive', 'spam', 'trash']).optional(),
	/** IDs of labels to add */
	labels: z.uuid().array().max(200).default([]),
	read: z.boolean().default(false),
	starred: z.boolean().default(false),
	/** Never treat the message as spam */
	trusted: z.boolean().default(false),
});
export interface Filter extends z.infer<typeof Filter> {}

export const EmailSettings = z.object({
	/** Added below new messages */
	signature: RichTextDocument.nullable(),
	/** Addresses whose messages can always load remote images */
	trustedSenders: z.string().max(255).array().max(10_000),
	labels: Label.array().max(200),
	filters: Filter.array().max(500),
});
export interface EmailSettings extends z.infer<typeof EmailSettings> {}

export const EmailConfig = z
	.object({
		inbound: z.object({
			enabled: z.boolean(),
			port: z.int().min(1).max(65535),
			/** Max inbound message size in KB */
			max_size: z.number().min(0),
			/** Override the web SSL certificate for STARTTLS */
			ssl_key: z.string().optional(),
			ssl_cert: z.string().optional(),
			/** What happens to messages that aren't from the domain they claim to be from */
			spoofed: z.literal(['policy', 'spam', 'inbox']),
			/** Maximum number of simultaneous connections */
			max_clients: z.int().min(1),
			/** Receives messages to addresses that nobody has */
			catch_all: z.object({
				enabled: z.boolean(),
				/** Username of the admin who receives them instead of every admin */
				username: z.string().optional(),
			}),
		}),
		/** How long messages stay in trash and spam before they are permanently deleted. Set to zero to keep them */
		trash_duration: zt.duration().min({ seconds: 0 }),
		limits: z.object({
			/** Maximum size of a user's mailbox in MB. Set to zero for no limit */
			user_size: z.number().min(0),
			/** Maximum size of the attachments of a message being sent in KB */
			attachments_size: z.number().min(1),
		}),
		uploads: UploadConfig,
	})
	.register(locales.zod, { prefix: 'email.config' });
export interface EmailConfig extends z.infer<typeof EmailConfig> {}

declare module '@axium/core/plugins' {
	export interface $PluginConfigs {
		'@axium/email': EmailConfig;
	}
}

serverConfigs.set('@axium/email', EmailConfig);

/**
 * Split a plain text body into new content and the quoted ("nested") part of top-posted replies.
 * Note this only handles plain text; quotes in HTML bodies are not detected.
 */
export function splitQuoted(text: string): { content: string; quoted: string | null } {
	const lines = text.split('\n');

	let start = lines.findIndex(line => /^\s*>/.test(line) || /^-{2,}\s*Original Message\s*-{2,}$/i.test(line));
	if (start == -1) return { content: text, quoted: null };

	// include the attribution line (e.g. "On <date>, <name> wrote:") and blank lines directly above
	let above = start - 1;
	while (above >= 0 && !lines[above].trim()) above--;
	if (above >= 0 && /wrote:\s*$/.test(lines[above])) start = above;

	const content = lines.slice(0, start).join('\n').trimEnd();
	if (!content.trim()) return { content: text, quoted: null };

	return { content, quoted: lines.slice(start).join('\n') };
}

/** Make a list snippet from a body, excluding quoted replies */
export function makeSnippet(text?: string | null): string | null {
	if (!text) return null;
	const { content } = splitQuoted(text);
	return (
		content
			.slice(0, 2000)
			.replaceAll(/ ?<https?:[^>]*>/g, '')
			.replaceAll(/\s+/g, ' ')
			.trim()
			.slice(0, 160)
			.toWellFormed() || null
	);
}

declare module '@axium/core/socket' {
	export interface ServerToClient {
		'email.received': z.ZodFunction<z.ZodTuple<[typeof Email]>, z.ZodVoid>;
	}
}

addServerToClient({ 'email.received': [Email] });

const EmailAPI = {
	'users/:id/email': {
		GET: [EmailListQuery, Email.array()],
		PUT: [EmailInit, Email],
		PATCH: [EmailBulkChange, Email.array()],
		DELETE: [EmailBulkDelete, z.object({})],
	},
	'users/:id/email/counts': {
		GET: EmailCounts,
	},
	'users/:id/email/addresses': {
		GET: [z.object({ query: z.string().min(1).max(255) }), Mailbox.array()],
	},
	'users/:id/email/settings': {
		GET: EmailSettings,
		PATCH: [EmailSettings.partial(), EmailSettings],
	},
	'email/:id': {
		GET: Email,
		PATCH: [EmailChangeable, Email],
		DELETE: Email,
	},
	'email/:id/attachments': {
		PUT: [AttachmentInit, AttachmentUpload],
	},
	'email/:id/attachments/:attachmentId': {
		DELETE: Attachment,
	},
	// These are only available on servers with @axium/storage
	'email/:id/files': {
		PUT: [AttachFiles, Attachment.array()],
	},
	'email/:id/attachments/:attachmentId/file': {
		PUT: [SaveToFiles, z.object({ itemId: z.uuid() })],
	},
	'email/:id/headers': {
		GET: z.object({ headers: z.string().nullable() }),
	},
	'email/:id/thread': {
		GET: Email.array(),
	},
} as const;

type EmailAPI = typeof EmailAPI;

declare module '@axium/core/api' {
	export interface $API extends EmailAPI {}
}

Object.assign($API, EmailAPI);
