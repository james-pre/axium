import { fetchAPI } from '@axium/client/requests';
import type { SyncStore } from '@axium/client/sync';
import { countEmails, defaultSettings, type Author, type BulkChanges } from '@axium/email/client';
import * as changes from '@axium/email/client/sync';
import type { Email, EmailCounts, EmailSettings } from '@axium/email/common';
import type { AccountInfo } from '@axium/mobile/account';
import { saveAccountResponses } from '@axium/mobile/savedResponses';
import type {} from '@axium/storage/common';
import { keepMessages, useContents } from './contents';
import { emailSync } from './sync';

interface Mailbox {
	emails: Email[];
	/** Whether the messages are known */
	ready: boolean;
	counts: EmailCounts;
	/** IDs of sent messages the server doesn't have yet */
	unsent: Set<string>;
}

let mailbox = $state.raw<Mailbox>({ emails: [], ready: false, counts: countEmails([]), unsent: new Set() }),
	settings = $state.raw<EmailSettings>(defaultSettings),
	user = $state.raw<Author>({ id: '', username: '', isAdmin: false }),
	hasFiles = $state(false);

export const store = {
	get mailbox(): Mailbox {
		return mailbox;
	},
	get settings(): EmailSettings {
		return settings;
	},
	get user(): Author {
		return user;
	},
	/** Whether the server has the user's files */
	get hasFiles(): boolean {
		return hasFiles;
	},
};

/** The sync store of the account that was opened */
export let sync: SyncStore;

let account: AccountInfo;

function render(): void {
	const emails = sync.get('emails');
	mailbox = { emails, ready: sync.ready, counts: countEmails(emails), unsent: changes.unsentIds(sync) };
}

const savedEndpoints = ['session', 'users/:id/email/settings', 'users/:id/storage/usage', 'email/:id/headers'];

/** How long after the last change messages are saved for reading offline, in milliseconds */
const keepDelay = 2000;

let keepTimer: ReturnType<typeof setTimeout> | undefined;

function keepLater(): void {
	clearTimeout(keepTimer);
	keepTimer = setTimeout(() => {
		if (sync.status != 'offline') void keepMessages(account, sync);
	}, keepDelay);
}

/**
 * Shows the account's messages, starting with the ones saved on the device.
 * @returns a function that stops showing changes
 */
export function openMailbox(opened: AccountInfo): () => void {
	account = opened;
	useContents(account);
	saveAccountResponses(account, endpoint => savedEndpoints.includes(endpoint));
	user = { id: account.userId, username: account.account.split('@')[0], isAdmin: false };
	sync = emailSync(account);
	render();

	const stopChanges = sync.onChange(() => {
		render();
		keepLater();
	});
	const stopRefused = sync.onRefused(() => void loadSettings());

	return () => {
		clearTimeout(keepTimer);
		stopChanges();
		stopRefused();
	};
}

async function loadSettings(): Promise<void> {
	settings = changes.withPendingSettings(sync, await fetchAPI('GET', 'users/:id/email/settings', {}, user.id));
}

async function loadUser(): Promise<void> {
	({ user } = await fetchAPI('GET', 'session'));
}

async function findFiles(): Promise<void> {
	hasFiles = await fetchAPI('GET', 'users/:id/storage/usage', {}, user.id).then(
		() => true,
		() => false
	);
}

/** Loads what isn't synced, which was saved the last time when the server can't be reached. */
export async function loadAccount(): Promise<void> {
	await Promise.all([loadSettings(), loadUser(), findFiles()]);
}

export function findEmail(id: string): Email | undefined {
	return mailbox.emails.find(email => email.id == id);
}

export async function updateSettings(updated: Partial<EmailSettings>): Promise<void> {
	const previous = settings;
	settings = { ...settings, ...updated };
	try {
		await changes.updateSettings(sync, user.id, updated);
	} catch (error) {
		settings = previous;
		throw error;
	}
}

export async function changeMessages(ids: string[], options: BulkChanges): Promise<void> {
	await changes.changeMessages(sync, user.id, ids, options);
}

export async function removeMessages(emails: Email[]): Promise<void> {
	await changes.removeMessages(sync, user.id, emails);
}
