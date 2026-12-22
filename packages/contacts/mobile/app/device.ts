import type { SyncStore } from '@axium/client/sync';
import { format } from '@axium/contacts/client';
import { Contact, Init } from '@axium/contacts/common';
import { errorMessage } from '@axium/mobile/ui';
import type { Photo } from '@axium/mobile/pictures';
import { downloadPicture, isPictureCurrent, picturePath, userPicture } from '@axium/mobile/pictures';
import { readPhoto } from '@axium/mobile/photo';
import { text } from '@james-pre/locales';
import { File, Utils } from '@nativescript/core';
import { columnCount, contactFrom, kinds, mergeRows, photoKind, rowsOf, type Row } from './rows';
import { contactPicture, deleteContact, saveContact, savePicture } from './store.svelte';

const { RawContacts, Data, Settings, CALLER_IS_SYNCADAPTER } = android.provider.ContactsContract;
const { ContentProviderOperation } = android.content;

/** Changing this writes every contact to the device again */
const formatVersion = '1';

/** How many operations to apply at once, so the app stays responsive in between */
const batchSize = 200;

/** Pictures are shrunk to this many pixels, since Android limits how much can be sent at once */
const pictureSize = 512;

export function resolver(): android.content.ContentResolver {
	return Utils.android.getApplicationContext().getContentResolver();
}

/** Runs `read` for each row of a query. */
export function query<T>(
	uri: android.net.Uri,
	columns: string[],
	where: string | null,
	parameters: string[],
	read: (cursor: android.database.Cursor) => T,
	order: string | null = null
): T[] {
	const cursor = resolver().query(uri, columns, where!, parameters, order!);
	if (!cursor) throw new Error(text('contacts.mobile.unreadable'));
	const results: T[] = [];
	try {
		while (cursor.moveToNext()) results.push(read(cursor));
	} finally {
		cursor.close();
	}
	return results;
}

const dataColumns = ['mimetype', 'is_primary', ...Array.from({ length: columnCount }, (_, i) => `data${i + 1}`)];

/** Reads the details matching a condition, except pictures. */
export function readRows(where: string, ...parameters: string[]): Row[] {
	return query(
		Data.CONTENT_URI,
		dataColumns,
		`${where} AND mimetype IN (${Object.values(kinds)
			.map(kind => `'${kind}'`)
			.join(', ')})`,
		parameters,
		cursor => ({
			kind: cursor.getString(0),
			isPrimary: !!cursor.getInt(1),
			data: Array.from({ length: columnCount }, (_, i) => cursor.getString(i + 2)),
		}),
		'_id'
	);
}

/** A contact of the account in Android's contacts */
interface DeviceEntry {
	rawId: string;
	/** The ID on the server, unless it was created on the device */
	contactId: string | null;
	/** Which version of the contact was written */
	written: string | null;
	/** Which version of the picture was written */
	writtenPicture: string | null;
	/** Identifies the picture that was written */
	pictureHash: string;
	isChanged: boolean;
	isDeleted: boolean;
	/** Increases with each change */
	version: number;
}

const { SYNC1, SYNC2, SYNC3, SYNC4 } = {
	/** Which version of the contact was written */
	SYNC1: 'sync1',
	/** The contact as it was written, as JSON */
	SYNC2: 'sync2',
	/** Which version of the picture was written */
	SYNC3: 'sync3',
	/** The hash of the picture that was written */
	SYNC4: 'sync4',
};

/** Whether the contact being pushed can't be saved as it is, rather than the server being unreachable */
class InvalidContactError extends Error {}

/** Copies contacts between a sync store and the account's contacts on the device. */
export class DeviceContacts {
	private readonly uris: Record<'contacts' | 'data' | 'settings', android.net.Uri>;

	constructor(
		private readonly account: android.accounts.Account,
		private readonly userId: string,
		private readonly sync: SyncStore
	) {
		const asSyncAdapter = (uri: android.net.Uri) =>
			uri
				.buildUpon()
				.appendQueryParameter(CALLER_IS_SYNCADAPTER, 'true')
				.appendQueryParameter('account_name', account.name)
				.appendQueryParameter('account_type', account.type)
				.build();
		this.uris = {
			contacts: asSyncAdapter(RawContacts.CONTENT_URI),
			data: asSyncAdapter(Data.CONTENT_URI),
			settings: asSyncAdapter(Settings.CONTENT_URI),
		};
	}

	private entries(): DeviceEntry[] {
		return query(this.uris.contacts, ['_id', 'sourceid', SYNC1, SYNC3, SYNC4, 'dirty', 'deleted', 'version'], null, [], cursor => ({
			rawId: cursor.getString(0),
			contactId: cursor.getString(1),
			written: cursor.getString(2),
			writtenPicture: cursor.getString(3),
			pictureHash: cursor.getString(4) ?? '',
			isChanged: !!cursor.getInt(5),
			isDeleted: !!cursor.getInt(6),
			version: cursor.getInt(7),
		}));
	}

	private updateEntry(rawId: string, changes: Record<string, string | null>, version?: number): boolean {
		const values = new android.content.ContentValues();
		for (const [column, value] of Object.entries(changes)) values.put(column, value!);
		const where = version === undefined ? '_id = ?' : `_id = ? AND version = ${version}`;
		return resolver().update(this.uris.contacts, values, where, [rawId]) > 0;
	}

	private removeEntry(rawId: string): void {
		resolver().delete(this.uris.contacts, '_id = ?', [rawId]);
	}

	/** Identifies the picture an entry has, or an empty string without one */
	private currentPictureHash(rawId: string): string {
		const [hash] = query(Data.CONTENT_URI, ['data15'], `raw_contact_id = ? AND mimetype = '${photoKind}'`, [rawId], cursor => {
			const picture = cursor.getBlob(0);
			return picture ? String(java.util.Arrays.hashCode(picture)) : '';
		});
		return hash ?? '';
	}

	private pictureOf(rawId: string): Photo {
		const entry = android.net.Uri.withAppendedPath(RawContacts.CONTENT_URI, rawId);
		return { ...readPhoto(android.net.Uri.withAppendedPath(entry, 'display_photo')), type: 'image/jpeg' };
	}

	/** Shows the account's contacts in the device's contacts app, which hides contacts without a group by default. */
	public show(): void {
		const values = new android.content.ContentValues();
		values.put('account_name', this.account.name);
		values.put('account_type', this.account.type);
		values.put('ungrouped_visible', '1');
		values.put('should_sync', '1');
		resolver().insert(this.uris.settings, values);
	}

	public removeAll(): void {
		resolver().delete(this.uris.contacts, null!, null!);
	}

	public get hasChanges(): boolean {
		return this.entries().some(entry => entry.isChanged || entry.isDeleted);
	}

	/**
	 * Sends changes made in other apps to the server.
	 * @returns why some contacts couldn't be saved, which stay as they are on the device
	 */
	public async push(): Promise<string[]> {
		const issues: string[] = [];

		for (const entry of this.entries()) {
			if (!entry.isChanged && !entry.isDeleted) continue;
			try {
				await this.pushEntry(entry);
			} catch (error) {
				if (!(error instanceof InvalidContactError)) throw error;
				issues.push(error.message);
			}
		}

		return issues;
	}

	private async pushEntry({ rawId, contactId, isDeleted, version, pictureHash }: DeviceEntry): Promise<void> {
		if (isDeleted) {
			if (contactId) await deleteContact(this.sync, contactId);
			this.removeEntry(rawId);
			return;
		}

		const current = contactId ? this.sync.get('contacts').find(contact => contact.id == contactId) : null;
		if (current === undefined) return;

		const init = this.changedContact(rawId, current);
		const saved = init ? await saveContact(this.sync, this.userId, { ...init, id: current?.id }) : current!;
		this.updateEntry(rawId, { sourceid: saved.id, [SYNC2]: JSON.stringify(saved) });

		const hash = this.currentPictureHash(rawId);
		if (hash != pictureHash) {
			await savePicture(this.sync, saved.id, hash ? this.pictureOf(rawId) : null);
			this.updateEntry(rawId, { [SYNC4]: hash });
		}

		this.updateEntry(rawId, { dirty: '0' }, version);
	}

	/** What to save for an entry, or `null` when only things Axium doesn't store have changed */
	private changedContact(rawId: string, current: Contact | null): Init | null {
		const rows = readRows('raw_contact_id = ?', rawId);

		let init: Init | null;
		try {
			if (current) {
				const [base] = query(RawContacts.CONTENT_URI, [SYNC2], '_id = ?', [rawId], cursor => cursor.getString(0));
				init = mergeRows(current, base ? Contact.parse(JSON.parse(base)) : current, rows);
			} else init = { ...contactFrom(rows), relationships: [], custom: [] };
			if (!init) return null;
		} catch (error) {
			const name = rows.find(row => row.kind == kinds.name)?.data[0];
			throw new InvalidContactError((name ? name + ': ' : '') + errorMessage(error));
		}

		const { error } = Init.safeParse(init);
		if (error) throw new InvalidContactError(`${format.name(init)}: ${error.issues.map(issue => issue.message).join(', ')}`);
		return init;
	}

	/** Makes the device's contacts the same as the sync store's, except for ones that still have changes to send. */
	public async write(): Promise<void> {
		const contacts = this.sync.get('contacts');
		const names = new Map(contacts.map(contact => [contact.id, format.name(contact)]));
		const entries = new Map<string, DeviceEntry>();

		for (const entry of this.entries()) {
			if (!entry.contactId) continue;
			if (names.has(entry.contactId) && !entries.has(entry.contactId)) entries.set(entry.contactId, entry);
			else this.removeEntry(entry.rawId);
		}

		let operations = new java.util.ArrayList<android.content.ContentProviderOperation>();
		const apply = async () => {
			if (operations.isEmpty()) return;
			resolver().applyBatch('com.android.contacts', operations);
			operations = new java.util.ArrayList();
			await new Promise<void>(resolve => setTimeout(resolve));
		};

		for (const contact of contacts) {
			const entry = entries.get(contact.id);
			if (entry?.isChanged || entry?.isDeleted || entry?.written == contactVersion(contact)) continue;
			this.addOperations(operations, contact, entry?.rawId, id => names.get(id));
			if (operations.size() >= batchSize) await apply();
		}
		await apply();

		await this.writePictures(contacts);
	}

	private addOperations(
		operations: java.util.ArrayList<android.content.ContentProviderOperation>,
		contact: Contact,
		rawId: string | undefined,
		relatedName: (id: string) => string | undefined
	): void {
		const index = operations.size();
		const entryValues = {
			account_name: this.account.name,
			account_type: this.account.type,
			sourceid: contact.id,
			[SYNC1]: contactVersion(contact),
			[SYNC2]: JSON.stringify(contact),
		};

		const entry = rawId
			? ContentProviderOperation.newUpdate(this.uris.contacts).withSelection('_id = ?', [rawId])
			: ContentProviderOperation.newInsert(this.uris.contacts);
		for (const [column, value] of Object.entries(entryValues)) entry.withValue(column, value);
		operations.add(entry.build());

		if (rawId) {
			const { length } = Object.values(kinds);
			operations.add(
				ContentProviderOperation.newDelete(this.uris.data)
					.withSelection(`raw_contact_id = ? AND mimetype IN (${Array(length).fill('?').join(', ')})`, [
						rawId,
						...Object.values(kinds),
					])
					.build()
			);
		}

		const link = { kind: kinds.link, data: [contact.id, 'Axium', text('contacts.mobile.open_in_axium')], isPrimary: false };

		for (const { kind, data, isPrimary } of [...rowsOf(contact, relatedName), link]) {
			const row = ContentProviderOperation.newInsert(this.uris.data).withValue('mimetype', kind);
			if (rawId) row.withValue('raw_contact_id', rawId);
			else row.withValueBackReference('raw_contact_id', index);
			if (isPrimary) row.withValue('is_primary', '1');
			for (const [i, value] of data.entries()) if (value) row.withValue(`data${i + 1}`, value);
			operations.add(row.build());
		}
	}

	private async writePictures(contacts: Contact[]): Promise<void> {
		const entries = new Map(this.entries().map(entry => [entry.contactId, entry]));

		for (const contact of contacts) {
			const entry = entries.get(contact.id);
			const version = pictureVersion(contact);
			if (!entry || entry.isChanged || entry.isDeleted || entry.writtenPicture == version) continue;

			const picture = await picturedBy(contact);
			if (picture === undefined) continue;

			resolver().delete(this.uris.data, `raw_contact_id = ? AND mimetype = '${photoKind}'`, [entry.rawId]);
			if (picture) {
				const values = new android.content.ContentValues();
				values.put('raw_contact_id', entry.rawId);
				values.put('mimetype', photoKind);
				values.put('data15', picture as any);
				resolver().insert(this.uris.data, values);
			}
			this.updateEntry(entry.rawId, { [SYNC3]: version, [SYNC4]: this.currentPictureHash(entry.rawId) });
		}
	}
}

function contactVersion(contact: Contact): string {
	return `${formatVersion}:${contact.updatedAt.getTime()}`;
}

function pictureVersion(contact: Contact): string {
	if (contact.linkedUserId) return `${contact.linkedUserId}:${contact.updatedAt.getTime()}`;
	return contact.hasPicture === false ? 'none' : String(contact.updatedAt.getTime());
}

/** The picture of a contact as a JPEG, `null` when it has none, or `undefined` when it couldn't be downloaded */
async function picturedBy(contact: Contact): Promise<androidNative.Array<number> | null | undefined> {
	if (!contact.linkedUserId && contact.hasPicture === false) return null;

	const route = contact.linkedUserId ? userPicture(contact.linkedUserId) : contactPicture(contact.id);
	const file = picturePath(route);
	if (contact.linkedUserId || !File.exists(file) || !isPictureCurrent(route, contact.updatedAt)) {
		const downloaded = await downloadPicture(route, contact.linkedUserId ? undefined : contact.updatedAt);
		if (!downloaded) return downloaded;
	}

	const picture = android.graphics.BitmapFactory.decodeFile(file);
	if (!picture) return null;
	const scale = Math.min(1, pictureSize / Math.max(picture.getWidth(), picture.getHeight()));
	const output = new java.io.ByteArrayOutputStream();
	android.graphics.Bitmap.createScaledBitmap(
		picture,
		Math.round(picture.getWidth() * scale),
		Math.round(picture.getHeight() * scale),
		true
	).compress(android.graphics.Bitmap.CompressFormat.JPEG, 90, output);
	return output.toByteArray();
}
