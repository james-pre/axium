import { fetchAPI } from '@axium/client/requests';
import type { SyncStore } from '@axium/client/sync';
import { format } from '@axium/contacts/client';
import type { Contact, Init } from '@axium/contacts/common';
import type { AccountInfo } from '@axium/mobile/account';
import { removePicture, uploadPicture, type Photo } from '@axium/mobile/pictures';
import { contactSync } from './sync';

export const store = $state<{ contacts: Contact[]; ready: boolean }>({ contacts: [], ready: false });

let sync: SyncStore | undefined;

/** Orders names the way the user's language does */
const collator = java.text.Collator.getInstance();

function render(): void {
	store.contacts = (sync?.get('contacts') ?? []).toSorted((first, second) => collator.compare(format.name(first), format.name(second)));
	store.ready = !!sync?.ready;
}

/**
 * Shows the account's contacts, starting with the ones saved on the device.
 * @returns a function that stops showing changes
 */
export function openContacts(account: AccountInfo): () => void {
	sync = contactSync(account);
	render();
	return sync.onChange(render);
}

/** Creates a contact, or updates the one with the ID in `init`. */
export async function saveContact(sync: SyncStore, userId: string, init: Init & { id?: string }): Promise<Contact> {
	const saved = await sync.write(() =>
		init.id ? fetchAPI('PATCH', 'contacts/:id', init, init.id) : fetchAPI('PUT', 'users/:id/contacts', init, userId)
	);
	sync.put('contacts', saved);
	return saved;
}

/** Deletes a contact, including when the server already has. */
export async function deleteContact(sync: SyncStore, id: string): Promise<void> {
	await sync.write(() =>
		fetchAPI('DELETE', 'contacts/:id', {}, id).catch(error => {
			if (error?.status != 404) throw error;
		})
	);
	sync.remove(id);
}

export function contactPicture(id: string): string {
	return '/raw/contacts/pfp/' + id;
}

/** Replaces a contact's picture, or removes it without a `photo`. */
export async function savePicture(sync: SyncStore, id: string, photo: Photo | null): Promise<void> {
	await sync.write(() => (photo ? uploadPicture(contactPicture(id), photo) : removePicture(contactPicture(id))));
	sync.put('contacts', await fetchAPI('GET', 'contacts/:id', {}, id));
}
