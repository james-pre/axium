import * as ai from '../common.js';
import { fetchAPI, origin, prefix } from '@axium/client/requests';
import { uploadChunked, type ProgressHandler } from '@axium/client/uploads';

function raw(path: string): URL {
	if (prefix[0] == '/') return new URL('/raw/ai/' + path, origin);
	const url = new URL(prefix);
	url.pathname = '/raw/ai/' + path;
	return url;
}

/** What uploading needs from a file */
export type AttachedFile = Pick<File, 'name' | 'size' | 'type'> & { stream(): ReadableStream<Uint8Array<ArrayBuffer>> };

/**
 * Uploads a file to a conversation's sandbox
 * @param path Relative to the attachments folder
 */
export async function attach(
	conversationId: string,
	file: AttachedFile,
	path: string = file.name,
	onProgress?: ProgressHandler,
	signal?: AbortSignal
): Promise<ai.Attachment> {
	const upload = await fetchAPI('PUT', 'ai/sandbox/:id/attachments', { name: path, size: file.size, type: file.type }, conversationId);

	const result = await uploadChunked({
		endpoint: raw('attachments'),
		token: upload.token,
		stream: file.stream(),
		itemSize: file.size,
		maxTransferSize: upload.max_transfer_size,
		onProgress,
		signal,
	});

	return ai.Attachment.parse(result);
}

/** Where a file in a conversation's sandbox can be downloaded */
export function downloadURL(conversationId: string, path: string): string {
	const url = raw('sandbox/' + conversationId);
	url.searchParams.set('path', path);
	return url.href;
}

/** The sandbox file a link points to: absolute paths under `/work`, or paths relative to it */
export function linkedPath(href: string): string | undefined {
	if (/^([a-z][\w+.-]*:|[#?]|\/\/)/i.test(href)) return;
	if (href.startsWith('/') && !href.startsWith('/work/')) return;
	try {
		return decodeURI(href);
	} catch {
		return href;
	}
}

/** Resolves links in a conversation's messages that point to files in its sandbox */
export function sandboxLinks(conversationId: string): (href: string) => string | undefined {
	return href => {
		const path = linkedPath(href);
		return path && downloadURL(conversationId, path);
	};
}
