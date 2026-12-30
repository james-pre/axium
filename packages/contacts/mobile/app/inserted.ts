import { copyBytes } from '@axium/mobile/photo';
import type { Photo } from '@axium/mobile/pictures';
import { parsePhone } from './phoneNumbers';
import {
	addressTypes,
	columnCount,
	contactFrom,
	emailTypes,
	kinds,
	phoneTypes,
	photoKind,
	typeColumns,
	type DeviceContact,
	type Row,
} from './rows';

const { Insert } = android.provider.ContactsContract.Intents;

/** What another app wants to add to a new or existing contact */
export interface Inserted {
	details: DeviceContact;
	photo: Photo | null;
}

const phoneExtras = [
	[Insert.PHONE, Insert.PHONE_TYPE],
	[Insert.SECONDARY_PHONE, Insert.SECONDARY_PHONE_TYPE],
	[Insert.TERTIARY_PHONE, Insert.TERTIARY_PHONE_TYPE],
];

const emailExtras = [
	[Insert.EMAIL, Insert.EMAIL_TYPE],
	[Insert.SECONDARY_EMAIL, Insert.SECONDARY_EMAIL_TYPE],
	[Insert.TERTIARY_EMAIL, Insert.TERTIARY_EMAIL_TYPE],
];

function isPhoneValid(written: string | null | undefined): boolean {
	try {
		return !!written && !!parsePhone(written);
	} catch {
		return false;
	}
}

/** The details other apps write out in full, the way Android stores them */
function writtenOut(intent: android.content.Intent): android.content.ContentValues[] {
	const values = androidx.core.content.IntentCompat.getParcelableArrayListExtra(intent, Insert.DATA, android.content.ContentValues.class);
	return Array.from({ length: values?.size() ?? 0 }, (_, i) => values!.get(i));
}

function photoFrom(details: android.content.ContentValues[]): Photo | null {
	const picture = details.find(values => values.getAsString('mimetype') == photoKind)?.getAsByteArray('data15');
	return picture ? { data: copyBytes(picture), type: 'image/jpeg' } : null;
}

/** Reads what an app wants to add to a contact, leaving out phone numbers that aren't valid. */
export function insertedBy(intent: android.content.Intent): Inserted {
	const extras = intent.getExtras();
	const written = (key: string) => extras?.get(key)?.toString().trim() || null;

	/** The type and label columns for an extra that is either one of Android's types or a label */
	function typeFrom(types: Parameters<typeof typeColumns>[0], key: string): [string, string | null] {
		const type = written(key);
		return type && /^\d+$/.test(type) ? [type, null] : typeColumns(types, type);
	}

	const name = written(Insert.NAME);
	const names = name?.split(/\s+/) ?? [];
	const surname = names.length > 1 ? names.pop() : null;
	const details = writtenOut(intent);

	const rows: Row[] = [
		...details.map(values => ({
			kind: values.getAsString('mimetype'),
			data: Array.from({ length: columnCount }, (_, i) => values.getAsString(`data${i + 1}`)),
			isPrimary: !!Number(values.getAsString('is_primary')),
		})),
		{ kind: kinds.name, data: [name, names.join(' '), surname] },
		{ kind: kinds.organization, data: [written(Insert.COMPANY), null, null, written(Insert.JOB_TITLE)] },
		{ kind: kinds.note, data: [written(Insert.NOTES)] },
		...phoneExtras.map(([phone, type], i) => ({
			kind: kinds.phone,
			data: [written(phone), ...typeFrom(phoneTypes, type)],
			isPrimary: !i,
		})),
		...emailExtras.map(([email, type], i) => ({
			kind: kinds.email,
			data: [written(email), ...typeFrom(emailTypes, type)],
			isPrimary: !i,
		})),
	];

	const address = written(Insert.POSTAL);
	if (address)
		rows.push({ kind: kinds.address, data: [address, ...typeFrom(addressTypes, Insert.POSTAL_TYPE), address], isPrimary: true });

	return {
		details: contactFrom(rows.filter(row => row.kind != kinds.phone || isPhoneValid(row.data[0]))),
		photo: photoFrom(details),
	};
}
