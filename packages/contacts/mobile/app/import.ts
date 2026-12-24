import type { SyncStore } from '@axium/client/sync';
import { format } from '@axium/contacts/client';
import type { Contact } from '@axium/contacts/common';
import { accountType } from '@axium/mobile/account';
import { query } from '@axium/mobile/provider';
import { readPhoto } from '@axium/mobile/photo';
import { readRows } from './device';
import { contactFrom } from './rows';
import { saveContact } from '@axium/contacts/client/sync';
import { savePicture } from './store.svelte';

/** A contact on the phone that isn't from the user's Axium account */
export interface PhoneContact {
	id: string;
	name: string;
	picture: string | null;
	/** Whether the user already has a contact with the same name */
	isKnown: boolean;
}

export function phoneContacts(known: Contact[]): PhoneContact[] {
	const { Contacts, RawContacts } = android.provider.ContactsContract;
	const own = new Set(
		query(RawContacts.CONTENT_URI, ['contact_id'], 'account_type = ? AND deleted = 0', [accountType], cursor => cursor.getString(0))
	);
	const names = new Set(known.map(contact => format.name(contact).toLowerCase()));

	return query(
		Contacts.CONTENT_URI,
		['_id', 'display_name', 'photo_uri'],
		null,
		[],
		cursor => ({ id: cursor.getString(0), name: cursor.getString(1) ?? '', picture: cursor.getString(2) }),
		'sort_key'
	)
		.filter(contact => !own.has(contact.id))
		.map(contact => ({ ...contact, isKnown: names.has(contact.name.toLowerCase()) }));
}

/** Copies a contact from the phone to the user's Axium account. */
export async function importContact(sync: SyncStore, userId: string, { id, picture }: PhoneContact): Promise<void> {
	const saved = await saveContact(sync, userId, { ...contactFrom(readRows('contact_id = ?', id)), relationships: [], custom: [] });
	if (picture) await savePicture(sync, saved.id, readPhoto(android.net.Uri.parse(picture)));
}
