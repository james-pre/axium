import { fetchAPI, NetworkError } from '@axium/client/requests';
import type { SyncStore } from '@axium/client/sync';
import { attachmentURL } from '@axium/email/client';
import { getInvitation } from '@axium/email/client/invitations';
import { Email, hasInvitation, type Attachment } from '@axium/email/common';
import type { AccountInfo } from '@axium/mobile/account';
import { downloadFile, readJSON, writeJSON } from '@axium/mobile/files';
import ByteSize from '@james-pre/byte-size';
import { ApplicationSettings, File, Folder, knownFolders, path, Utils } from '@nativescript/core';
import * as z from 'zod';
import { pendingFiles } from './attachments.svelte';

const ownerKey = 'messages.owner';

/** How many of the newest messages are always available offline */
const keptMessages = 300;

/** How many messages stay on the device once they were opened */
const maxMessages = 1000;

/** The largest attachment that is saved before it is opened */
const maxAttachmentSize = ByteSize.from('10 MB');

/** What isn't synced, along with the message ID that changes whenever a draft does */
const Content = Email.pick({ messageId: true, html: true, content: true, quote: true });
export interface Content extends z.infer<typeof Content> {}

function root(): Folder {
	return knownFolders.documents().getFolder('messages');
}

function contentPath(id: string): string {
	return path.join(root().getFolder(id).path, 'content.json');
}

/** Discards what was saved for another account. This has to happen before anything is loaded. */
export function useContents(account: AccountInfo): void {
	const owner = `${account.userId}@${account.server}`;
	if (ApplicationSettings.getString(ownerKey) == owner) return;
	root().clearSync();
	ApplicationSettings.setString(ownerKey, owner);
}

/** The content of a message, if it is on the device */
export function savedContent(email: Email): Content | null {
	// Drafts have it until the server has them
	if (email.content !== undefined) return email;
	if (!Folder.exists(path.join(root().path, email.id))) return null;
	try {
		const { success, data } = Content.safeParse(readJSON(contentPath(email.id)));
		return success && data.messageId == email.messageId ? data : null;
	} catch (error) {
		console.warn('Ignoring invalid saved message:', error);
		return null;
	}
}

async function fetchContent({ id }: Email): Promise<Content> {
	const content = Content.parse(await fetchAPI('GET', 'email/:id', {}, id));
	try {
		writeJSON(contentPath(id), content);
	} catch (error) {
		console.error('Could not save a message:', error);
	}
	return content;
}

/** The content of a message, which is saved for reading it offline */
export async function loadContent(email: Email): Promise<Content> {
	return savedContent(email) ?? (await fetchContent(email));
}

/** Where an attachment is saved on the device, whether or not it is */
export function attachmentPath({ emailId, id, filename }: Attachment): string {
	const name = filename.replaceAll('/', '_').replace(/^\.+/, '_').slice(-100) || '_';
	return path.join(root().getFolder(emailId).getFolder(id).path, name);
}

const loading = new Map<string, Promise<string>>();

/** Gets an attachment, resolving with where it is saved on the device. */
export function loadAttachment(attachment: Attachment): Promise<string> {
	const filePath = attachmentPath(attachment);
	if (File.exists(filePath)) return Promise.resolve(filePath);

	const existing = loading.get(attachment.id);
	if (existing) return existing;

	const promise = downloadFile(new URL(attachmentURL(attachment)), attachment.filename, filePath).finally(() =>
		loading.delete(attachment.id)
	);
	loading.set(attachment.id, promise);
	return promise;
}

/** An attachment as an address that web pages can use without a connection */
export async function attachmentSource(attachment: Attachment): Promise<string> {
	const filePath = await loadAttachment(attachment);
	const content = java.nio.file.Files.readAllBytes(new java.io.File(filePath).toPath());
	return `data:${attachment.contentType};base64,${java.util.Base64.getEncoder().encodeToString(content)}`;
}

function isMetered(): boolean {
	const { CONNECTIVITY_SERVICE } = android.content.Context;
	const manager = Utils.android.getApplicationContext().getSystemService(CONNECTIVITY_SERVICE) as android.net.ConnectivityManager;
	return manager.isActiveNetworkMetered();
}

/** Removes saved messages that no longer exist, and the ones that were saved the longest ago when there are too many. */
function prune(sync: SyncStore): void {
	const known = new Set(sync.get('emails').map(({ id }) => id));
	const pending = pendingFiles(sync);
	const folders = (root().getEntitiesSync() as Folder[]).filter(({ name }) => !pending.has(name));
	const [kept, deleted] = [folders.filter(({ name }) => known.has(name)), folders.filter(({ name }) => !known.has(name))];
	const excess = kept
		.sort((first, second) => +first.lastModified - +second.lastModified)
		.slice(0, Math.max(kept.length - maxMessages, 0));
	for (const folder of [...deleted, ...excess]) folder.removeSync();
}

async function keep(emails: Email[]): Promise<void> {
	const saveLarge = !isMetered();

	for (const email of emails) {
		try {
			if (!savedContent(email)) {
				await fetchContent(email);
				if (hasInvitation(email)) await getInvitation(email.id);
			}
			for (const attachment of email.attachments) {
				if (attachment.inline || (saveLarge && attachment.size <= maxAttachmentSize)) await loadAttachment(attachment);
			}
		} catch (error) {
			if (error instanceof NetworkError) return;
			console.warn('Could not save a message for reading offline:', error);
		}
	}
}

let keeping: Promise<void> | undefined;

/** Saves the newest messages with their attachments, so they can be read offline. */
export async function keepMessages(account: AccountInfo, sync: SyncStore): Promise<void> {
	if (keeping) return await keeping;
	useContents(account);

	prune(sync);
	const newest = sync
		.get('emails')
		.filter(({ folder }) => folder != 'spam' && folder != 'trash')
		.sort((first, second) => +second.received - +first.received)
		.slice(0, keptMessages);

	keeping = keep(newest).finally(() => (keeping = undefined));
	await keeping;
}
