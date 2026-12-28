import ByteSize from '@james-pre/byte-size';
import { fetchAPI } from '@axium/client/requests';
import { defineChange, saved, type SyncStore } from '@axium/client/sync';
import { mailDomain, uploadAttachment } from '@axium/email/client';
import { syncedParts } from '@axium/email/client/sync';
import { Attachment } from '@axium/email/common';
import { readFile, type PickedFile } from '@axium/mobile/files';
import { File } from '@nativescript/core';
import { SvelteMap } from 'svelte/reactivity';
import * as z from 'zod';
import { attachmentPath } from './contents';

/** How much of each attachment is uploaded from 0 to 1, by ID */
export const uploads = new SvelteMap<string, number>();

const attach = defineChange('email.attach', {
	input: z.object({ attachment: Attachment }),
	apply(objects, { attachment }) {
		const email = objects.find('emails', attachment.emailId);
		if (!email || email.attachments.some(({ id }) => id == attachment.id)) return;
		objects.put('emails', { ...email, attachments: [...email.attachments, attachment] });
	},
	async send({ attachment }) {
		const { id, emailId, filename: name, contentType: type, contentId } = attachment;
		const draft = await fetchAPI('GET', 'email/:id', {}, emailId);
		const filePath = attachmentPath(attachment);
		// The response to an earlier upload may have been lost
		if (draft.folder != 'drafts' || draft.attachments.some(other => other.id == id) || !File.exists(filePath))
			return saved('emails', syncedParts(draft));

		uploads.set(id, 0);
		try {
			const added = await uploadAttachment(
				emailId,
				{ name, type, size: Number(attachment.size), stream: () => readFile(filePath) },
				{ id, contentId: contentId ?? undefined, onProgress: (uploaded, total) => uploads.set(id, uploaded / total) }
			);
			return saved('emails', syncedParts({ ...draft, attachments: [...draft.attachments, added] }));
		} finally {
			uploads.delete(id);
		}
	},
});

/** IDs of the drafts with files that aren't uploaded yet */
export function pendingFiles(sync: SyncStore): Set<string> {
	return new Set(sync.pendingOf(attach).map(({ input }) => input.attachment.emailId));
}

/**
 * Adds a file to a draft, which is uploaded once there is a connection.
 * @param inline Whether the file is shown in the content
 */
export async function attachFile(sync: SyncStore, emailId: string, file: PickedFile, inline: boolean): Promise<Attachment> {
	const attachment: Attachment = {
		id: crypto.randomUUID(),
		emailId,
		filename: file.name.slice(-255),
		contentType: file.type,
		size: ByteSize.from(file.size),
		contentId: inline ? `${crypto.randomUUID()}@${mailDomain()}` : null,
		inline,
	};
	file.save(attachmentPath(attachment));
	await sync.change(attach, { attachment });
	return attachment;
}
