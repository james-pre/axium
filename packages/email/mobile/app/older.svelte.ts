import { fetchAPI } from '@axium/client/requests';
import { listEmails, newestOnDevices, withChanges, type BulkChanges } from '@axium/email/client';
import { syncedParts } from '@axium/email/client/sync';
import type { Email, EmailListQuery } from '@axium/email/common';
import { SvelteMap } from 'svelte/reactivity';

/** How many messages are loaded at once */
const pageSize = 100;

let emails = $state.raw<Email[]>([]);

/** How far lists were loaded, by their query */
const progress = new SvelteMap<string, { loaded: number; isComplete: boolean }>();

function add(loaded: Email[]): void {
	const ids = new Set(loaded.map(({ id }) => id));
	emails = [...emails.filter(({ id }) => !ids.has(id)), ...loaded.map(syncedParts)];
}

/** Messages of external accounts that aren't kept on this device, and are only here until the app is closed */
export const older = {
	get emails(): Email[] {
		return emails;
	},
	find(id: string): Email | undefined {
		return emails.find(email => email.id == id);
	},
	change(ids: string[], changes: BulkChanges): void {
		if (emails.length) emails = emails.map(email => (ids.includes(email.id) ? withChanges(email, changes) : email));
	},
	remove(ids: string[]): void {
		emails = emails.flatMap(email => {
			if (!ids.includes(email.id)) return [email];
			return email.folder == 'trash' ? [] : [{ ...email, folder: 'trash' as const }];
		});
	},
	isComplete(query: Partial<EmailListQuery>): boolean {
		return !!progress.get(JSON.stringify(query))?.isComplete;
	},
	/**
	 * Loads more messages of a list.
	 * @param kept The messages of the listed mailbox that are on this device
	 */
	async load(user: Parameters<typeof newestOnDevices>[0] & { id: string }, query: Partial<EmailListQuery>, kept: Email[]): Promise<void> {
		const key = JSON.stringify(query);
		const since = newestOnDevices(user, query.account);
		if (!since) return;

		const messages = { ...query, conversations: false };
		const start = progress.get(key)?.loaded ?? listEmails(kept, messages).filter(({ received }) => received >= since).length;
		const loaded = await fetchAPI('GET', 'users/:id/email', { ...messages, limit: pageSize, offset: start }, user.id);
		add(loaded);
		progress.set(key, { loaded: start + loaded.length, isComplete: loaded.length < pageSize });
	},
	/** Loads every message of a conversation. */
	async loadThread(id: string): Promise<void> {
		add(await fetchAPI('GET', 'email/:id/thread', {}, id));
	},
};
