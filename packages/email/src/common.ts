import { serverConfigs } from '@axium/core';
import { $API } from '@axium/core/api';
import { builtinColors, Color, encodeColor } from '@axium/core/color';
import type {} from '@axium/core/plugins';
import { addServerToClient } from '@axium/core/socket';
import { UploadConfig } from '@axium/core/uploads';
import { RichTextDocument, toEmailText, type RichTextNode } from '@axium/rich-text';
import byteSize from '@james-pre/byte-size/zod';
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
	size: byteSize(),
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
	max_transfer_size: byteSize(),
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
	/**
	 * The sender's address, which can be of an external account. Only admins can choose freely.
	 * Defaults to the address that received the message being replied to.
	 */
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
	/** The external account a message is in, if it isn't in the user's mailbox on this server */
	accountId: z.uuid().nullish(),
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
	/** Only list messages in this external account. Otherwise accounts that are separate mailboxes are left out. */
	account: z.uuid().optional(),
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
	/** The external account the folder is in, with the same meaning as when listing */
	account: z.uuid().optional(),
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

/** The most labels a user can have */
export const maxLabels = 200;

export function newLabel(name: string, labels: Label[]): Label {
	return { id: crypto.randomUUID(), name, color: encodeColor(builtinColors[labels.length % builtinColors.length], true) };
}

/** Changes received messages that match every condition that is set */
export const Filter = z.object({
	id: z.uuid(),
	from: z.string().trim().max(255).optional().register(locales.zod, { key: 'email.settings.filter_from' }),
	/** Matches any recipient, or the address the message was delivered to */
	to: z.string().trim().max(255).optional().register(locales.zod, { key: 'email.settings.filter_to' }),
	subject: z.string().trim().max(255).optional().register(locales.zod, { key: 'email.settings.filter_subject' }),
	/** Words the message has to include */
	words: z.string().trim().max(255).optional().register(locales.zod, { key: 'email.settings.filter_words' }),
	hasAttachment: z.boolean().optional().register(locales.zod, { key: 'email.settings.filter_attachment' }),
	folder: z
		.literal(['archive', 'spam', 'trash'])
		.optional()
		.register(locales.zod, { key: 'email.settings.filter_folder', prefix: 'email', placeholder: 'email.inbox' }),
	/** IDs of labels to add */
	labels: z.uuid().array().max(200).default([]),
	read: z.boolean().default(false).register(locales.zod, { key: 'email.settings.filter_read' }),
	starred: z.boolean().default(false).register(locales.zod, { key: 'email.settings.filter_starred' }),
	/** Never treat the message as spam */
	trusted: z.boolean().default(false).register(locales.zod, { key: 'email.settings.filter_trusted' }),
});
export interface Filter extends z.infer<typeof Filter> {}

export const EmailSettings = z.object({
	/** Added below new messages */
	signature: RichTextDocument.nullable(),
	/** Addresses whose messages can always load remote images */
	trustedSenders: z.string().max(255).toLowerCase().array().max(10_000),
	labels: Label.array().max(maxLabels),
	filters: Filter.array().max(500),
});
export interface EmailSettings extends z.infer<typeof EmailSettings> {}

/** The feature that lets users connect external accounts */
export const accountsFeature = 'email-external-accounts';

export const MailServer = z.object({
	host: z.string().trim().nonempty().max(253),
	port: z.int().min(1).max(65535),
	encryption: z.literal(['tls', 'starttls']).register(locales.zod, { prefix: 'email.encryption' }),
	username: z.string().nonempty().max(255),
	/** A certificate in PEM format that is trusted without being issued by a known authority */
	certificate: z.string().max(20_000).nullish(),
});
export interface MailServer extends z.infer<typeof MailServer> {}

export const MailServerInit = MailServer.extend({
	/** Only optional when changing a server */
	password: z.string().nonempty().max(1000).optional(),
});
export interface MailServerInit extends z.infer<typeof MailServerInit> {}

/**
 * Why something with an external account doesn't work.
 * - `refused`: this server isn't allowed to connect to the address
 * - `unreachable`: there is no connection
 * - `certificate`: the certificate isn't trusted
 * - `login`: the username or password is wrong
 * - `unsupported`: it isn't the expected kind of server
 * - `full`: this server doesn't allow more messages
 * - `changes`: the other server didn't accept some changes
 */
export const accountProblems = ['refused', 'unreachable', 'certificate', 'login', 'unsupported', 'full', 'changes', 'unknown'] as const;

export const AccountProblem = z.literal(accountProblems);
export type AccountProblem = z.infer<typeof AccountProblem>;

/** What the user can change about an external account */
const accountOptions = {
	/** Shown for the account and as the sender of its messages */
	name: z.string().trim().nonempty().max(100),
	/** Other addresses that belong to the account */
	aliases: z.email().max(255).toLowerCase().array().max(50),
	/** Show the messages in their own mailbox instead of with all others */
	separate: z.boolean(),
	/** Keep messages on the other server when they are deleted forever here */
	keep: z.boolean(),
	/** Older messages aren't imported */
	since: z.coerce.date().nullable(),
};

/** An account on another mail server, whose messages are kept in sync */
export const EmailAccount = z.object({
	id: z.uuid(),
	userId: z.uuid(),
	address: z.email().max(255),
	...accountOptions,
	incoming: MailServer,
	/** Not set if messages can't be sent from this account */
	outgoing: MailServer.nullable(),
	created: z.coerce.date(),
	/** When everything was last up to date */
	synced: z.coerce.date().nullable(),
	problem: AccountProblem.nullable(),
	/** Whether everything that was already on the other server is here */
	isImported: z.boolean(),
	/** How many of the messages on the other server are here */
	imported: z.int().nonnegative(),
	total: z.int().nonnegative().nullable(),
	/** Messages received before this aren't sent to devices that keep messages for offline use */
	devicesSince: z.coerce.date().nullable(),
});
export interface EmailAccount extends z.infer<typeof EmailAccount> {}

export const EmailAccountInit = z.object({
	address: z.email().max(255).toLowerCase(),
	name: accountOptions.name,
	aliases: accountOptions.aliases.default([]),
	separate: accountOptions.separate.default(false),
	keep: accountOptions.keep.default(false),
	since: accountOptions.since.default(null),
	incoming: MailServerInit,
	/** The password defaults to the one of the incoming server */
	outgoing: MailServerInit.nullable(),
});
export interface EmailAccountInit extends z.input<typeof EmailAccountInit> {}

export const EmailAccountChanges = z.object({ ...accountOptions, incoming: MailServerInit, outgoing: MailServerInit.nullable() }).partial();
export interface EmailAccountChanges extends z.infer<typeof EmailAccountChanges> {}

export const ServerCertificate = z.object({
	pem: z.string(),
	/** SHA-256 */
	fingerprint: z.string(),
	subject: z.string(),
	issuer: z.string(),
	validFrom: z.coerce.date(),
	validTo: z.coerce.date(),
});
export interface ServerCertificate extends z.infer<typeof ServerCertificate> {}

export const ServerCheck = z.object({
	problem: AccountProblem.nullable(),
	/** The certificate that isn't trusted, which the user can accept */
	certificate: ServerCertificate.nullish(),
});
export interface ServerCheck extends z.infer<typeof ServerCheck> {}

export const ServerChecks = z.object({ incoming: ServerCheck, outgoing: ServerCheck.nullable() });
export interface ServerChecks extends z.infer<typeof ServerChecks> {}

/** The servers of an account, along with its ID to check it using the saved passwords */
export const ServerChecksInit = EmailAccountInit.pick({ incoming: true, outgoing: true }).extend({ accountId: z.uuid().optional() });

/** Servers that an address likely uses */
export const SuggestedServers = z.object({
	incoming: MailServer.omit({ certificate: true }),
	outgoing: MailServer.omit({ certificate: true }),
});
export interface SuggestedServers extends z.infer<typeof SuggestedServers> {}

/** An IP address or a range of them, which can be followed by a port */
export const allowedAddressPattern =
	/^(?:\[[\da-f:.]+(?:\/\d{1,3})?\]|[\d.]+(?:\/\d{1,2})?)(?::\d{1,5})?$|^[\da-f:.]*:[\da-f:.]*:[\da-f:.]*(?:\/\d{1,3})?$/i;

export const EmailConfig = z
	.object({
		inbound: z.object({
			enabled: z.boolean(),
			port: z.int().min(1).max(65535),
			/** Max inbound message size */
			max_size: byteSize().strict().min('1 KiB').nullish().register(locales.zod, { placeholder: 'generic.no_limit' }),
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
			/** Maximum size of a user's mailbox */
			user_size: byteSize().strict().nullish().register(locales.zod, { placeholder: 'generic.no_limit' }),
			/** Maximum size of the attachments of a message being sent */
			attachments_size: byteSize().strict().min('1 KiB'),
		}),
		uploads: UploadConfig,
		/** Accounts on other mail servers that users connect */
		accounts: z
			.object({
				/** How many a user can connect */
				user_max: z.int().min(0),
				/** Maximum size of the messages imported for a user */
				user_size: byteSize().strict().nullish().register(locales.zod, { placeholder: 'generic.no_limit' }),
				/** Maximum number of accounts that are connected at once */
				max_connections: z.int().min(1),
				/** How often everything other than the inbox is checked */
				interval: zt.duration().min({ minutes: 1 }),
				/** Loopback, private and other reserved addresses that can be connected to, such as `127.0.0.1:1143` or `10.0.0.0/8` */
				allowed_addresses: z.string().regex(allowedAddressPattern).array(),
			})
			.register(locales.zod, { feature: accountsFeature }),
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

export const invitationAnswers = ['accepted', 'tentative', 'declined'] as const;

/** An event that a message is about */
export const Invitation = z.object({
	/** What the message is for: inviting, canceling, answering or only sharing an event */
	kind: z.literal(['request', 'cancel', 'reply', 'publish']),
	summary: z.string(),
	location: z.string().nullable(),
	start: z.coerce.date(),
	end: z.coerce.date(),
	isAllDay: z.boolean(),
	/** Describes how the event repeats */
	recurrence: z.string().nullable(),
	organizer: Mailbox.nullable(),
	attendees: Mailbox.extend({ status: z.literal(['needs-action', ...invitationAnswers]) }).array(),
	/** The user's answer, or `null` if the event isn't in their calendar */
	status: z.literal(['needs-action', ...invitationAnswers]).nullable(),
	/** The user's version of the event */
	eventId: z.uuid().nullable(),
	/** Whether the user already has a later version */
	isOutdated: z.boolean(),
	canAnswer: z.boolean(),
});
export interface Invitation extends z.infer<typeof Invitation> {}

/** Whether a message may be about an event */
export function hasInvitation({ attachments }: Pick<Email, 'attachments'>): boolean {
	return attachments.some(isCalendarFile);
}

export function isCalendarFile({ contentType, filename }: Pick<Attachment, 'contentType' | 'filename'>): boolean {
	return /^(text\/calendar|application\/ics)\b/i.test(contentType) || filename.toLowerCase().endsWith('.ics');
}

const EmailAPI = {
	'users/:id/email': {
		GET: [EmailListQuery, Email.array()],
		PUT: [EmailInit, Email],
		PATCH: [EmailBulkChange, Email.array()],
		DELETE: [EmailBulkDelete, z.object({})],
	},
	'users/:id/email/counts': {
		GET: [z.object({ account: z.uuid().optional() }), EmailCounts],
	},
	'users/:id/email/accounts': {
		GET: EmailAccount.array(),
		PUT: [EmailAccountInit, EmailAccount],
	},
	'users/:id/email/accounts/check': {
		POST: [ServerChecksInit, ServerChecks],
	},
	'users/:id/email/accounts/servers': {
		GET: [z.object({ address: z.email().max(255) }), SuggestedServers],
	},
	'email/accounts/:id': {
		PATCH: [EmailAccountChanges, EmailAccount],
		DELETE: EmailAccount,
	},
	'email/accounts/:id/sync': {
		POST: z.object({}),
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
	// This is only available on servers with @axium/calendar
	'email/:id/invitation': {
		GET: z.object({ invitation: Invitation.nullable() }),
		PUT: [z.object({ status: z.literal(invitationAnswers) }), z.object({ invitation: Invitation.nullable() })],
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
