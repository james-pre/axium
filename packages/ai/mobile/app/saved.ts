import { Conversation, Message, Models, Preferences } from '@axium/ai/common';
import type { AccountInfo } from '@axium/mobile/account';
import { ApplicationSettings, File, knownFolders, path, type Folder } from '@nativescript/core';
import * as z from 'zod';

const ownerKey = 'ai.owner';

/** How many conversations are kept for reading offline */
const maxConversations = 50;

const SavedConversation = z.object({ ...Conversation.shape, messages: Message.array() });
export type SavedConversation = z.infer<typeof SavedConversation>;

/** What the server allows and prefers, which the app needs before anything else */
export const Setup = z.object({
	models: Models,
	preferences: Preferences,
	/** Whether conversations have a sandbox */
	sandbox: z.boolean(),
	isAdmin: z.boolean(),
});
export interface Setup extends z.infer<typeof Setup> {}

function rethrow(error: unknown): never {
	throw error;
}

function folder(): Folder {
	return knownFolders.documents().getFolder('conversations');
}

const setupPath = path.join(knownFolders.documents().path, 'setup.json');

function read<Schema extends z.ZodType>(filePath: string, schema: Schema): z.infer<Schema> | null {
	if (!File.exists(filePath)) return null;
	try {
		return schema.parse(JSON.parse(File.fromPath(filePath).readTextSync(rethrow)));
	} catch (error) {
		console.warn(`Ignoring invalid saved file ${filePath}:`, error);
		return null;
	}
}

function write(filePath: string, value: unknown): void {
	try {
		File.fromPath(filePath).writeTextSync(JSON.stringify(value), rethrow);
	} catch (error) {
		console.error(`Could not save ${filePath}:`, error);
	}
}

/** Discards what was saved for another account. */
export function useSaved(account: AccountInfo): void {
	const owner = `${account.userId}@${account.server}`;
	if (ApplicationSettings.getString(ownerKey) == owner) return;
	folder().clearSync();
	if (File.exists(setupPath)) File.fromPath(setupPath).removeSync();
	ApplicationSettings.setString(ownerKey, owner);
}

export function savedSetup(): Setup | null {
	return read(setupPath, Setup);
}

export function saveSetup(setup: Setup): void {
	write(setupPath, setup);
}

function conversationPath(id: string): string {
	return path.join(folder().path, id + '.json');
}

export function savedConversation(id: string): SavedConversation | null {
	return read(conversationPath(id), SavedConversation);
}

/** Keeps a conversation for reading offline, in place of the one opened the longest ago. */
export function saveConversation(conversation: SavedConversation): void {
	write(conversationPath(conversation.id), conversation);

	const files = folder().getEntitiesSync() as File[];
	const excess = files.length - maxConversations;
	if (excess <= 0) return;
	for (const file of files.sort((first, second) => +first.lastModified - +second.lastModified).slice(0, excess)) file.removeSync();
}

export function forgetConversation(id: string): void {
	const filePath = conversationPath(id);
	if (File.exists(filePath)) File.fromPath(filePath).removeSync();
}
