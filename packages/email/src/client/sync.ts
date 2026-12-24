import { text } from '@axium/client';
import { fetchAPI } from '@axium/client/requests';
import { defineChange, saved, schemas, type LocalObjects, type SyncStore } from '@axium/client/sync';
import * as z from 'zod';
import {
	Attachment,
	draftText,
	Email,
	EmailBulkChange,
	EmailInit,
	EmailSettings,
	makeSnippet,
	type Attachment as EmailAttachment,
} from '../common.js';
import { changeEmails, deleteEmails, type BulkChanges } from './actions.js';
import { removeAttachment } from './attachments.js';
import { toInit, type Composition } from './compose.js';

declare module '@axium/client/sync' {
	interface $Objects {
		emails: Email;
	}
}

schemas.set('emails', Email.extend({ attachments: Attachment.array().default([]) }));

/** The types a sync store needs for the functions here */
export const syncedTypes = ['emails'];

/** A message with only what is synced, since the rest would not be updated along with it */
export function syncedParts({ html: _, content: _content, quote: _quote, conversation: _conversation, ...email }: Email): Email {
	return email;
}

const ComposedMessage = z.object({ id: z.uuid(), userId: z.uuid(), init: EmailInit });
type ComposedMessage = z.infer<typeof ComposedMessage>;

/** Puts a message that was written on this device in a folder. */
function putComposed(objects: LocalObjects, { id, userId, init }: ComposedMessage, time: Date, folder: 'drafts' | 'sent'): void {
	const existing = objects.find('emails', id);
	if (existing && existing.folder != 'drafts') return;

	const replied = init.quote && objects.find('emails', init.quote.emailId);
	const forwarded = init.attachmentsFrom && objects.find('emails', init.attachmentsFrom);
	const body = draftText(init);

	objects.put('emails', {
		messageId: id,
		references: [],
		threadId: init.inReplyTo && replied ? replied.threadId : id,
		replyTo: [],
		starred: false,
		labels: [],
		size: 0,
		attachments: forwarded ? forwarded.attachments.filter(attachment => !attachment.inline) : [],
		...existing,
		id,
		userId,
		from: { name: existing?.from.name, address: init.from ?? existing?.from.address ?? '' },
		to: init.to,
		cc: init.cc,
		bcc: init.bcc,
		subject: init.subject,
		inReplyTo: init.inReplyTo,
		text: body,
		snippet: makeSnippet(body),
		content: init.content ?? null,
		quote: init.quote ?? null,
		date: time,
		received: time,
		folder,
		read: true,
	});
}

/** Sends a composed message to the server, which may only just have gotten the message it replies to. */
async function putMessage({ id, userId, init }: ComposedMessage, objects: LocalObjects, isDraft: boolean) {
	const replied = init.quote && objects.find('emails', init.quote.emailId);
	const inReplyTo = init.inReplyTo && (replied?.messageId ?? init.inReplyTo);
	const email = await fetchAPI('PUT', 'users/:id/email', { ...init, inReplyTo, id, draftId: null, isDraft }, userId);
	return { ...saved('emails', syncedParts(email)), id: email.id };
}

const save = defineChange('email.save', {
	input: ComposedMessage,
	apply: (objects, message, time) => putComposed(objects, message, time, 'drafts'),
	send: (message, objects) => putMessage(message, objects, true),
	merge(previous, next) {
		if (previous.id != next.id) return;
		const attachmentsFrom = previous.init.attachmentsFrom ?? next.init.attachmentsFrom;
		return { ...next, init: { ...next.init, attachmentsFrom } };
	},
});

const send = defineChange('email.send', {
	input: ComposedMessage.extend({
		/** How many attachments the message has to have */
		attachmentCount: z.int().nonnegative(),
	}),
	apply: (objects, message, time) => putComposed(objects, message, time, 'sent'),
	async send({ attachmentCount, ...message }, objects) {
		if (attachmentCount) {
			const draft = await fetchAPI('GET', 'email/:id', {}, message.id).catch(error => {
				if (error?.status != 404) throw error;
			});
			const isSent = draft && draft.folder != 'drafts';
			if (!isSent && (draft?.attachments.length ?? 0) < attachmentCount)
				throw Object.assign(new Error(text('email.missing_attachments')), { status: 409 });
		}
		return await putMessage(message, objects, false);
	},
});

const change = defineChange('email.change', {
	input: EmailBulkChange.extend({ ids: z.uuid().array(), userId: z.uuid() }),
	apply(objects, { ids, changes, addLabels, removeLabels }) {
		for (const id of ids) {
			const email = objects.find('emails', id);
			if (!email) continue;
			const { folder = email.folder, ...flags } = changes;
			objects.put('emails', {
				...email,
				...flags,
				folder: email.folder == 'drafts' ? email.folder : folder,
				labels: [...new Set([...email.labels, ...addLabels])].filter(label => !removeLabels.includes(label)),
			});
		}
	},
	async send({ userId, ids, changes, addLabels, removeLabels }) {
		return saved('emails', ...(await changeEmails(userId, ids, { ...changes, addLabels, removeLabels })));
	},
});

const remove = defineChange('email.delete', {
	input: z.object({ userId: z.uuid(), ids: z.uuid().array(), forever: z.boolean() }),
	apply: (objects, { ids }) => objects.remove(...ids),
	async send({ userId, ids, forever }) {
		await deleteEmails(userId, ids, forever);
		return { deleted: ids };
	},
});

/** Finds an attachment, whose ID changes when it is copied to a message that is forwarded. */
function findFile({ attachments }: Email, wanted: Pick<EmailAttachment, 'id' | 'filename' | 'size'>): EmailAttachment | undefined {
	return (
		attachments.find(({ id }) => id == wanted.id) ??
		attachments.find(({ filename, size }) => filename == wanted.filename && size == wanted.size)
	);
}

const detach = defineChange('email.detach', {
	input: z.object({ emailId: z.uuid(), ...Attachment.pick({ id: true, filename: true, size: true }).shape }),
	apply(objects, { emailId, ...wanted }) {
		const email = objects.find('emails', emailId);
		if (!email) return;
		const removed = findFile(email, wanted);
		objects.put('emails', { ...email, attachments: email.attachments.filter(attachment => attachment != removed) });
	},
	async send({ emailId, ...wanted }) {
		const email = await fetchAPI('GET', 'email/:id', {}, emailId);
		const removed = findFile(email, wanted);
		if (!removed) return saved('emails', syncedParts(email));
		await removeAttachment({ emailId, id: removed.id }).catch(error => {
			if (error?.status != 404) throw error;
		});
		return saved('emails', syncedParts({ ...email, attachments: email.attachments.filter(attachment => attachment != removed) }));
	},
});

const changeSettings = defineChange('email.settings', {
	input: z.object({ userId: z.uuid(), changes: EmailSettings.partial() }),
	apply() {},
	async send({ userId, changes }) {
		await fetchAPI('PATCH', 'users/:id/email/settings', changes, userId);
		// Clients that save responses need the latest one
		await fetchAPI('GET', 'users/:id/email/settings', {}, userId).catch(() => null);
		return {};
	},
	merge: (previous, next) => ({ ...next, changes: { ...previous.changes, ...next.changes } }),
});

function toMessage(userId: string, id: string, composition: Composition): ComposedMessage {
	return { id, userId, init: EmailInit.parse(toInit(composition)) };
}

/** Saves a message as a draft with an ID that is chosen here. */
export async function saveMessage(sync: SyncStore, userId: string, id: string, composition: Composition): Promise<void> {
	await sync.change(save, toMessage(userId, id, composition));
}

/**
 * Sends a message now or once there is a connection.
 * It is saved first, so it is still a draft if the server refuses to send it.
 */
export async function sendMessage(sync: SyncStore, userId: string, id: string, composition: Composition): Promise<void> {
	await saveMessage(sync, userId, id, composition);
	const attachmentCount = sync.find('emails', id)?.attachments.length ?? 0;
	await sync.change(send, { ...toMessage(userId, id, composition), attachmentCount });
}

/** IDs of the messages that will be sent once there is a connection */
export function unsentIds(sync: SyncStore): Set<string> {
	return new Set(sync.pendingOf(send).map(({ input }) => input.id));
}

export async function changeMessages(sync: SyncStore, userId: string, ids: string[], options: BulkChanges): Promise<void> {
	const { addLabels = [], removeLabels = [], ...changes } = options;
	await sync.change(change, { userId, ids, changes, addLabels, removeLabels });
}

/** Moves messages to trash, or deletes them forever if that is where they are. */
export async function removeMessages(sync: SyncStore, userId: string, emails: Pick<Email, 'id' | 'folder'>[]): Promise<void> {
	const { trashed = [], deleted = [] } = Object.groupBy(emails, ({ folder }) =>
		folder == 'trash' || folder == 'drafts' ? 'deleted' : 'trashed'
	);
	const idsOf = (list: Pick<Email, 'id'>[]) => list.map(({ id }) => id);
	if (trashed.length) await changeMessages(sync, userId, idsOf(trashed), { folder: 'trash' });
	if (deleted.length) await sync.change(remove, { userId, ids: idsOf(deleted), forever: false });
}

/** Deletes messages forever, even if they aren't in trash. */
export async function deleteForever(sync: SyncStore, userId: string, ids: string[]): Promise<void> {
	await sync.change(remove, { userId, ids, forever: true });
}

export async function detachFile(sync: SyncStore, emailId: string, attachment: EmailAttachment): Promise<void> {
	const { id, filename, size } = attachment;
	await sync.change(detach, { emailId, id, filename, size });
}

export async function updateSettings(sync: SyncStore, userId: string, changes: Partial<EmailSettings>): Promise<void> {
	await sync.change(changeSettings, { userId, changes });
}

/** Makes the changes the server doesn't have yet to its settings. */
export function withPendingSettings(sync: SyncStore, settings: EmailSettings): EmailSettings {
	return sync.pendingOf(changeSettings).reduce((result, { input }) => ({ ...result, ...input.changes }), settings);
}
