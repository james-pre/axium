import { fetchAPI } from '@axium/client';
import { origin } from '@axium/client/requests';
import { uploadChunked, type ProgressHandler } from '@axium/client/uploads';
import { Attachment } from '../common.js';

export interface UploadOptions {
	/** The ID the attachment gets */
	id?: string;
	/** Show the attachment in the body, which refers to it by this ID */
	contentId?: string;
	onProgress?: ProgressHandler;
	signal?: AbortSignal;
}

export interface AttachmentFile {
	name: string;
	size: number;
	type: string;
	stream(): ReadableStream<Uint8Array<ArrayBuffer>>;
}

/** Add a file to a draft */
export async function uploadAttachment(draftId: string, file: AttachmentFile, options: UploadOptions = {}): Promise<Attachment> {
	const { id, contentId, onProgress, signal } = options;

	const { token, max_transfer_size } = await fetchAPI(
		'PUT',
		'email/:id/attachments',
		{
			id,
			filename: file.name.slice(-255),
			contentType: file.type || 'application/octet-stream',
			size: file.size,
			contentId,
			inline: !!contentId,
		},
		draftId
	);

	return Attachment.parse(
		await uploadChunked({
			endpoint: new URL('/raw/email/upload', origin),
			token,
			stream: file.stream(),
			itemSize: file.size,
			maxTransferSize: max_transfer_size,
			onProgress,
			signal,
		})
	);
}

/** Where an attachment is downloaded from, or shown in the page if `inline` is set */
export function attachmentURL({ emailId, id }: Pick<Attachment, 'emailId' | 'id'>, inline: boolean = false): string {
	return `${origin}/api/email/${emailId}/attachments/${id}${inline ? '?inline' : ''}`;
}

export type PreviewKind = 'image' | 'audio' | 'video' | 'pdf' | 'text';

/** How an attachment can be shown, or `null` if it can only be downloaded */
export function previewKind({ contentType }: Pick<Attachment, 'contentType'>): PreviewKind | null {
	if (/^image\/(?:png|jpeg|gif|webp|avif|bmp)$/.test(contentType)) return 'image';
	if (contentType.startsWith('audio/')) return 'audio';
	if (contentType.startsWith('video/')) return 'video';
	if (contentType == 'application/pdf') return 'pdf';
	if (contentType == 'text/plain') return 'text';
	return null;
}

/** Copy an attachment to the user's files, which needs the server to have @axium/storage */
export async function saveToFiles({ emailId, id }: Pick<Attachment, 'emailId' | 'id'>): Promise<string> {
	const { itemId } = await fetchAPI('PUT', 'email/:id/attachments/:attachmentId/file', {}, emailId, id);
	return itemId;
}

/** Copy some of the user's files to a draft, which needs the server to have @axium/storage */
export async function attachFiles(draftId: string, items: string[]): Promise<Attachment[]> {
	return await fetchAPI('PUT', 'email/:id/files', { items }, draftId);
}

export async function removeAttachment({ emailId, id }: Pick<Attachment, 'emailId' | 'id'>): Promise<void> {
	await fetchAPI('DELETE', 'email/:id/attachments/:attachmentId', {}, emailId, id);
}
