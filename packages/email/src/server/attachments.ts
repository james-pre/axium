import { getConfig } from '@axium/core/plugins';
import type { UploadInit } from '@axium/core/uploads';
import { database } from '@axium/server/database';
import { contentDispositionFor, error, withError } from '@axium/server/requests';
import { UploadManager } from '@axium/server/uploads';
import type { Session } from '@axium/core';
import { ByteSize, type ByteSizeLike } from '@james-pre/byte-size';
import { sql } from 'kysely';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import type { Attachment, AttachmentInit, AttachmentUpload } from '../common.js';
import { addAttachment, attachmentsChanged } from './mailbox.js';
import { cleanContentType, cleanFilename } from './receive.js';

/** How long browsers can keep an attachment */
const cacheDuration = Temporal.Duration.from({ days: 1 });

/** Largest part of an attachment that is loaded at once, in bytes */
const chunkSize = 1024 * 1024;

/** Maximum size of a chunk in an upload */
const max_transfer_size = ByteSize.from('10 MB');

interface PendingAttachment extends Pick<Attachment, 'filename' | 'contentType' | 'contentId' | 'inline'> {
	id?: string;
	emailId: string;
}

const uploads = new UploadManager<UploadInit, PendingAttachment>(() => getConfig('@axium/email').uploads);

/** Read an attachment in parts, so that large ones aren't held in memory */
export async function* readAttachment(id: string, { bytes: size }: ByteSize): AsyncGenerator<Uint8Array<ArrayBuffer>> {
	for (let offset = 0; offset < size; offset += chunkSize) {
		const { chunk } = await database
			.selectFrom('email_attachments')
			.select(sql<Uint8Array<ArrayBuffer>>`substring(content from ${offset + 1}::int for ${chunkSize}::int)`.as('chunk'))
			.where('id', '=', id)
			.executeTakeFirstOrThrow();
		yield chunk;
	}
}

/** Throws if attachments with a total size can't be added to a draft */
export async function checkAttachmentSize(emailId: string, size: ByteSizeLike): Promise<void> {
	const { total } = await database
		.selectFrom('email_attachments')
		.select(eb => eb.fn.sum('size').as('total'))
		.where('emailId', '=', emailId)
		.executeTakeFirstOrThrow();

	const { attachments_size } = getConfig('@axium/email').limits;
	if (ByteSize.from(total ?? 0).add(size) > attachments_size)
		error(413, `Attachments can't be larger than ${attachments_size.toString()} in total`);
}

async function requireDraft(emailId: string): Promise<void> {
	await database
		.selectFrom('emails')
		.select('id')
		.where('id', '=', emailId)
		.where('folder', '=', 'drafts')
		.executeTakeFirstOrThrow()
		.catch(withError('Draft does not exist', 404));
}

/** Accept an attachment for a draft, whose content is uploaded separately */
export async function startUpload(emailId: string, init: AttachmentInit, session: Session): Promise<AttachmentUpload> {
	await requireDraft(emailId);
	await checkAttachmentSize(emailId, init.size);

	const filename = cleanFilename(init.filename);
	const contentType = cleanContentType(init.contentType);

	const token = uploads.start({ name: filename, size: BigInt(init.size), type: contentType }, session, {
		id: init.id,
		emailId,
		filename,
		contentType,
		contentId: init.contentId,
		inline: !!init.inline && !!init.contentId,
	});

	return { token, max_transfer_size };
}

uploads.addEndpoint('/raw/email/upload', async ({ file, data: { emailId, ...attachment }, init }) => {
	await requireDraft(emailId);
	await checkAttachmentSize(emailId, init.size);
	const added = await addAttachment(database, emailId, { ...attachment, content: new Uint8Array(await readFile(file)) }).catch(
		withError('Could not store attachment')
	);
	await attachmentsChanged(emailId);
	return added;
});

/** Types that browsers can show without running anything from the attachment */
const viewableTypes = /^(?:image\/(?:png|jpeg|gif|webp|avif|bmp)|audio\/[\w.+-]+|video\/[\w.+-]+|application\/pdf|text\/plain)$/;

export async function serveAttachment(emailId: string, attachmentId: string, inline: boolean): Promise<Response> {
	const attachment = await database
		.selectFrom('email_attachments')
		.select(['id', 'filename', 'contentType', 'size'])
		.where('id', '=', attachmentId)
		.where('emailId', '=', emailId)
		.executeTakeFirstOrThrow()
		.catch(withError('Attachment does not exist', 404));

	const viewable = inline && viewableTypes.test(attachment.contentType);
	const charset = attachment.contentType == 'text/plain' ? '; charset=utf-8' : '';

	const headers: Record<string, string> = {
		'Content-Type': viewable ? attachment.contentType + charset : 'application/octet-stream',
		'Content-Length': attachment.size.bytes.toString(),
		'Content-Disposition': contentDispositionFor(attachment.filename, '', viewable ? 'inline' : 'attachment'),
		'X-Content-Type-Options': 'nosniff',
		'Cache-Control': `private, max-age=${cacheDuration.total('seconds')}, immutable`,
	};

	// Browsers don't show PDFs in a sandbox
	if (attachment.contentType != 'application/pdf') headers['Content-Security-Policy'] = "default-src 'none'; sandbox";

	const content = Readable.toWeb(Readable.from(readAttachment(attachment.id, attachment.size), { objectMode: false }));
	return new Response(content as ReadableStream<Uint8Array<ArrayBuffer>>, { headers });
}
