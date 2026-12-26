import { fetchAPI } from '@axium/client/requests';
import type { SyncStore } from '@axium/client/sync';
import { defaultSettings, loadAccounts as fetchAccounts, type Author, type BulkChanges } from '@axium/email/client';
import * as changes from '@axium/email/client/sync';
import type { Email, EmailAccount, EmailSettings } from '@axium/email/common';
import type { AccountInfo } from '@axium/mobile/account';
import { saveAccountResponses } from '@axium/mobile/savedResponses';
import type {} from '@axium/storage/common';
import { keepMessages, useContents } from './contents';
import { older } from './older.svelte';
import { navigation } from './screens.svelte';
import { emailSync } from './sync';
import { saveAccounts } from './widget';

interface Mailbox {
	emails: Email[];
	/** Whether the messages are known */
	ready: boolean;
	/** IDs of sent messages the server doesn't have yet */
	unsent: Set<string>;
}

let mailbox = $state.raw<Mailbox>({ emails: [], ready: false, unsent: new Set() }),
	settings = $state.raw<EmailSettings>(defaultSettings),
	user = $state.raw<Author>({ id: '', username: '', isAdmin: false }),
	accounts = $state.raw<EmailAccount[]>([]),
	hasFiles = $state(false);

const owner = $derived<Author>({ ...user, accounts });

export const store = {
	get mailbox(): Mailbox {
		return mailbox;
	},
	get settings(): EmailSettings {
		return settings;
	},
	/** The user along with their external accounts */
	get user(): Author {
		return owner;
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
	mailbox = { emails, ready: sync.ready, unsent: changes.unsentIds(sync) };
}

const savedEndpoints = [
	'session',
	'users/:id/email/settings',
	'users/:id/email/accounts',
	'users/:id/storage/usage',
	'email/:id/headers',
	'email/:id/invitation',
];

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

/** Loads the external accounts, which servers without support for them don't have. */
export async function loadAccounts(): Promise<void> {
	accounts = await fetchAccounts(user.id).catch(error => {
		if (error?.status == 404) return [];
		throw error;
	});
	if (!accounts.some(({ id, separate }) => separate && id == navigation.account)) navigation.account = null;
	saveAccounts(user.id, accounts);
}

async function findFiles(): Promise<void> {
	hasFiles = await fetchAPI('GET', 'users/:id/storage/usage', {}, user.id).then(
		() => true,
		() => false
	);
}

/** Loads what isn't synced, which was saved the last time when the server can't be reached. */
export async function loadAccount(): Promise<void> {
	await Promise.all([loadSettings(), loadUser(), loadAccounts(), findFiles()]);
}

export function findEmail(id: string): Email | undefined {
	return mailbox.emails.find(email => email.id == id) ?? older.find(id);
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
	older.change(ids, options);
	await changes.changeMessages(sync, user.id, ids, options);
}

export async function removeMessages(emails: Email[]): Promise<void> {
	older.remove(emails.map(({ id }) => id));
	await changes.removeMessages(sync, user.id, emails);
}
