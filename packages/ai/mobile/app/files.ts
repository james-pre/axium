import { downloadURL, linkedPath } from '@axium/ai/client/sandbox';
import { downloadFile, openFile, saveToDownloads, shareFile } from '@axium/mobile/files';
import { iconForMime, type IconData } from '@axium/mobile/icons';
import arrowUpRight from '@axium/mobile/icons/arrow-up-right-from-square';
import download from '@axium/mobile/icons/download';
import shareNodes from '@axium/mobile/icons/share-nodes';
import { showMenu, toast } from '@axium/mobile/ui';
import { text } from '@james-pre/locales';
import { Utils } from '@nativescript/core';

export function nameOf(filePath: string): string {
	return filePath.slice(filePath.lastIndexOf('/') + 1);
}

/** The type of a file by its extension, where `.ts` is TypeScript instead of video */
function typeOf(filePath: string): string {
	const extension = /\.([^./]+)$/.exec(filePath)?.[1].toLowerCase() ?? '';
	if (extension == 'ts') return 'text/plain';
	return android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension) ?? 'application/octet-stream';
}

export function iconForFile(filePath: string): IconData {
	return iconForMime(typeOf(filePath));
}

/** Downloads a file from a conversation's sandbox, resolving with where it is on the device. */
export function fetchFile(conversationId: string, filePath: string): Promise<string> {
	return downloadFile(new URL(downloadURL(conversationId, filePath)), nameOf(filePath));
}

/** What can be done with a file in a conversation's sandbox, in a sheet at the bottom of the screen */
export function fileMenu(conversationId: string, filePath: string): Promise<void> {
	const name = nameOf(filePath);
	const type = typeOf(filePath);
	const fetched = () => fetchFile(conversationId, filePath);

	return showMenu(
		{ header: name },
		{ icon: arrowUpRight, text: text('ai.mobile.open'), action: async () => openFile(await fetched(), type) },
		{
			icon: download,
			text: text('ai.mobile.save'),
			action: async () => {
				if (await saveToDownloads(await fetched(), name, type)) toast(text('mobile.files.saved'));
			},
		},
		{ icon: shareNodes, text: text('ai.mobile.share'), action: async () => shareFile(await fetched(), type) }
	);
}

/** Opens a link in a conversation, which can point to a file in its sandbox. */
export async function openLink(conversationId: string, href: string): Promise<void> {
	const filePath = linkedPath(href);
	if (filePath) await fileMenu(conversationId, filePath);
	else if (/^(https?|mailto|tel):/i.test(href)) Utils.openUrl(href);
}
