import type { SyncStore } from '@axium/client/sync';
import { format } from '@axium/contacts/client';
import type { Contact } from '@axium/contacts/common';
import { accountType } from '@axium/mobile/account';
import { readText, type PickedFile } from '@axium/mobile/files';
import { readPhoto } from '@axium/mobile/photo';
import type { Photo } from '@axium/mobile/pictures';
import { query } from '@axium/mobile/provider';
import { readRows } from './device';
import { contactFrom, type DeviceContact } from './rows';
import { saveContact } from '@axium/contacts/client/sync';
import { savePicture } from './store.svelte';
import { parseVCards } from './vcard';

/** A contact from somewhere else that the user can copy to their Axium account */
export interface ImportableContact {
	id: string;
	name: string;
	/** Whether the user already has a contact with the same name */
	isKnown: boolean;
	read(): DeviceContact;
	readPhoto(): Photo | null;
}

function knownNames(known: Contact[]): Set<string> {
	return new Set(known.map(contact => format.name(contact).toLowerCase()));
}

/** The contacts on the phone that aren't from the user's Axium account */
export function phoneContacts(known: Contact[]): ImportableContact[] {
	const { Contacts, RawContacts } = android.provider.ContactsContract;
	const own = new Set(
		query(RawContacts.CONTENT_URI, ['contact_id'], 'account_type = ? AND deleted = 0', [accountType], cursor => cursor.getString(0))
	);
	const names = knownNames(known);

	return query(
		Contacts.CONTENT_URI,
		['_id', 'display_name', 'photo_uri'],
		null,
		[],
		cursor => ({ id: cursor.getString(0), name: cursor.getString(1) ?? '', picture: cursor.getString(2) }),
		'sort_key'
	)
		.filter(contact => !own.has(contact.id))
		.map(({ id, name, picture }) => ({
			id,
			name,
			isKnown: names.has(name.toLowerCase()),
			read: () => contactFrom(readRows('contact_id = ?', id)),
			readPhoto: () => (picture ? readPhoto(android.net.Uri.parse(picture)) : null),
		}));
}

/** The contacts in vCard files */
export async function fileContacts(files: PickedFile[], known: Contact[]): Promise<ImportableContact[]> {
	const names = knownNames(known);
	const contents = await Promise.all(files.map(readText));

	return contents.flatMap(parseVCards).map(({ name, rows, photo }) => ({
		id: crypto.randomUUID(),
		name,
		isKnown: names.has(name.toLowerCase()),
		read: () => contactFrom(rows),
		readPhoto: () => photo && { data: photo, type: 'image/jpeg' },
	}));
}

/** Copies a contact to the user's Axium account. */
export async function importContact(sync: SyncStore, userId: string, contact: ImportableContact): Promise<void> {
	const saved = await saveContact(sync, userId, { ...contact.read(), relationships: [], custom: [] });
	const photo = contact.readPhoto();
	if (photo) await savePicture(sync, saved.id, photo);
}
