import { fetchAPI } from '@axium/client/requests';
import { defineChange, saved, type SyncStore } from '@axium/client/sync';
import { format } from '@axium/contacts/client';
import type { Contact } from '@axium/contacts/common';
import type { AccountInfo } from '@axium/mobile/account';
import { readPhoto } from '@axium/mobile/photo';
import { cachePicture, removePicture, uploadPicture, writePhoto, type Photo } from '@axium/mobile/pictures';
import { File, knownFolders, path } from '@nativescript/core';
import * as z from 'zod';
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

export function contactPicture(id: string): string {
	return '/raw/contacts/pfp/' + id;
}

const pictureChange = defineChange('contacts.picture', {
	input: z.object({
		id: z.uuid(),
		/** The photo to upload, or `null` to remove the picture */
		photo: z.object({ path: z.string(), type: z.string() }).nullable(),
		updatedAt: z.coerce.date(),
	}),
	apply(objects, { id, photo, updatedAt }) {
		const contact = objects.find('contacts', id);
		if (contact) objects.put('contacts', { ...contact, hasPicture: !!photo, updatedAt });
	},
	async send({ id, photo }) {
		const route = contactPicture(id);
		if (!photo) await removePicture(route);
		else if (File.exists(photo.path)) {
			const { data } = readPhoto(android.net.Uri.fromFile(new java.io.File(photo.path)));
			await uploadPicture(route, { data, type: photo.type });
			File.fromPath(photo.path).removeSync();
		}
		return saved('contacts', await fetchAPI('GET', 'contacts/:id', {}, id));
	},
});

/** Replaces a contact's picture, or removes it without a `photo`. */
export async function savePicture(sync: SyncStore, id: string, photo: Photo | null): Promise<void> {
	const updatedAt = new Date();
	if (!photo) return await sync.change(pictureChange, { id, photo: null, updatedAt });

	cachePicture(contactPicture(id), photo, updatedAt);
	const filePath = path.join(knownFolders.documents().getFolder('uploads').path, crypto.randomUUID());
	writePhoto(filePath, photo);
	await sync.change(pictureChange, { id, photo: { path: filePath, type: photo.type }, updatedAt });
}
