import { format } from '@axium/contacts/client';
import type { Address, Contact, Email, Init, Phone, SigDate, SigDateLike } from '@axium/contacts/common';
import { countries } from '@axium/core';
import { countryName, text } from '@james-pre/locales';
import { pick } from 'utilium';
import { deviceCountry, dialedNumber, parsePhone } from './phoneNumbers';

/** The kinds of details Android keeps about a contact, as MIME types */
export const kinds = {
	name: 'vnd.android.cursor.item/name',
	nickname: 'vnd.android.cursor.item/nickname',
	organization: 'vnd.android.cursor.item/organization',
	phone: 'vnd.android.cursor.item/phone_v2',
	email: 'vnd.android.cursor.item/email_v2',
	address: 'vnd.android.cursor.item/postal-address_v2',
	website: 'vnd.android.cursor.item/website',
	event: 'vnd.android.cursor.item/contact_event',
	relation: 'vnd.android.cursor.item/relation',
	note: 'vnd.android.cursor.item/note',
	/** Opens the contact in this app from other ones */
	link: 'vnd.android.cursor.item/vnd.app.axium.contact',
} as const;

export const photoKind = 'vnd.android.cursor.item/photo';

/** How many of a row's `data` columns are used */
export const columnCount = 10;

/** One detail about a contact, the way Android stores it */
export interface Row {
	kind: string;
	/** The columns `data1`, `data2` and so on, whose meaning depends on the kind */
	data: (string | null | undefined)[];
	isPrimary?: boolean;
}

const customType = '0';

export const phoneTypes = { home: '1', mobile: '2', work: '3', 'work fax': '4', 'home fax': '5', pager: '6', other: '7', main: '12' };
export const emailTypes = { home: '1', work: '2', other: '3', mobile: '4' };
export const addressTypes = { home: '1', work: '2', other: '3' };
export const eventTypes = { anniversary: '1', other: '2' };
export const birthdayType = '3';

type Types = Record<string, string> & { other: string };

/** The type and label columns for a label, which is only written out when Android has no type for it */
export function typeColumns(types: Types, label: string | null | undefined): [string, string | null] {
	if (!label) return [types.other, null];
	const type = types[label.trim().toLowerCase()];
	return type ? [type, null] : [customType, label];
}

function labelOf(types: Types, type: string | null | undefined, label: string | null | undefined): string | null {
	if (type == customType) return clean(label);
	const name = Object.keys(types).find(name => types[name] == type);
	return name && name != 'other' ? name[0].toUpperCase() + name.slice(1) : null;
}

function clean(value: string | null | undefined): string | null {
	return value?.trim() || null;
}

function dateText({ year, month, day }: SigDateLike): string {
	const pad = (value: number, length: number) => String(value).padStart(length, '0');
	return `${year ? pad(year, 4) : '-'}-${pad(month!, 2)}-${pad(day!, 2)}`;
}

function parseDate(written: string | null | undefined): Omit<SigDate, 'label'> | null {
	const match = /^(\d{4}|--?)-?(\d{2})-?(\d{2})/.exec(written ?? '');
	if (!match) return null;
	const [, year, month, day] = match;
	return { year: year.startsWith('-') ? null : Number(year), month: Number(month), day: Number(day) };
}

/** Describes a contact the way Android stores it. Linked users and custom fields have no equivalent. */
export function rowsOf(contact: Init, relatedName: (id: string) => string | undefined): Row[] {
	const rows: Row[] = [];
	const { name, nickname, organization, phone, email, address, website, event, relation, note } = kinds;

	const names = [contact.givenName, contact.surname, contact.prefix, contact.givenName2, contact.suffix];
	if (contact.display || names.some(Boolean)) rows.push({ kind: name, data: [format.name(contact), ...names] });
	if (contact.nickname) rows.push({ kind: nickname, data: [contact.nickname] });
	if (contact.company || contact.jobTitle || contact.department)
		rows.push({ kind: organization, data: [contact.company, '1', null, contact.jobTitle, contact.department] });

	for (const item of contact.phones)
		rows.push({ kind: phone, data: [dialedNumber(item), ...typeColumns(phoneTypes, item.label)], isPrimary: item.isDefault });

	for (const item of contact.emails)
		rows.push({ kind: email, data: [item.email, ...typeColumns(emailTypes, item.label)], isPrimary: item.isDefault });

	for (const item of contact.addresses)
		rows.push({
			kind: address,
			data: [
				format.address(item),
				...typeColumns(addressTypes, item.label),
				[item.street1, item.street2].filter(Boolean).join('\n'),
				null,
				null,
				item.locality,
				item.subdivision,
				item.postalCode,
				countryName(item.country),
			],
			isPrimary: item.isDefault,
		});

	for (const url of contact.urls) rows.push({ kind: website, data: [url, '7'] });

	if (contact.birthMonth && contact.birthDay)
		rows.push({
			kind: event,
			data: [dateText({ year: contact.birthYear, month: contact.birthMonth, day: contact.birthDay }), birthdayType],
		});

	for (const item of contact.dates) rows.push({ kind: event, data: [dateText(item), ...typeColumns(eventTypes, item.label)] });

	for (const { to, label } of contact.relationships) {
		const related = relatedName(to);
		if (related) rows.push({ kind: relation, data: [related, customType, label] });
	}

	if (contact.notes) rows.push({ kind: note, data: [contact.notes] });

	return rows;
}

type Country = Address['country'];

/** Common ways to write a country that Android has no name for */
const countryAliases: Record<string, Country> = {
	america: 'US',
	'united states of america': 'US',
	uk: 'GB',
	'great britain': 'GB',
	england: 'GB',
	scotland: 'GB',
	wales: 'GB',
	'northern ireland': 'GB',
	holland: 'NL',
};

function normalizeCountry(written: string): string {
	return written.toLowerCase().replaceAll('.', '').replace(/^the /, '').trim();
}

function threeLetterCode(locale: java.util.Locale): string {
	try {
		return locale.getISO3Country();
	} catch {
		return '';
	}
}

/** Countries by their codes and their names in the device's language, English and their own languages */
function countryNames(): Map<string, Country> {
	const names = new Map<string, Country>(Object.entries(countryAliases));
	const known = new Set<string>(countries);

	const locales = java.util.Locale.getAvailableLocales();
	for (let i = 0; i < locales.length; i++) {
		const country = locales[i].getCountry();
		if (known.has(country)) names.set(normalizeCountry(locales[i].getDisplayCountry(locales[i])), country as Country);
	}

	for (const country of countries) {
		const locale = new java.util.Locale('', country);
		for (const name of [country, threeLetterCode(locale), locale.getDisplayCountry(java.util.Locale.ENGLISH), countryName(country)])
			if (name) names.set(normalizeCountry(name), country);
	}

	return names;
}

let countriesByName: Map<string, Country> | undefined;

function parseCountry(written: string | null): Country {
	countriesByName ??= countryNames();
	const name = written ?? deviceCountry();
	const country = countriesByName.get(normalizeCountry(name));
	if (!country) throw new Error(text('contacts.mobile.unknown_country', { country: name }));
	return country;
}

function parseAddress({ data, isPrimary }: Row): Address {
	const [street1, ...others] = (data[3] ?? '').split('\n');
	return {
		country: parseCountry(clean(data[9])),
		subdivision: clean(data[7]),
		locality: clean(data[6]),
		postalCode: clean(data[8]),
		street1: clean(street1),
		street2: clean(others.join(', ')),
		label: labelOf(addressTypes, data[1], data[2]),
		isDefault: !!isPrimary,
	};
}

function parseWebsite(written: string): string {
	return /^[a-z][a-z\d+.-]*:/i.test(written) ? written : 'https://' + written;
}

/** Leaves out items with the same `key` as an earlier one, and all but the first default. */
function distinct<T extends { isDefault?: boolean }>(items: T[], key: (item: T) => unknown): T[] {
	const byKey = new Map<unknown, T>();
	let hasDefault = false;
	for (const item of items) {
		if (item.isDefault && hasDefault) item.isDefault = false;
		hasDefault ||= !!item.isDefault;
		if (!byKey.has(key(item))) byKey.set(key(item), item);
	}
	return [...byKey.values()];
}

/** The parts of a contact that Android stores */
export type DeviceContact = Omit<Init, 'relationships' | 'custom' | 'linkedUserId'>;

/** Reads a contact from the way Android stores it, without its relationships since those are only names there. */
export function contactFrom(rows: Row[]): DeviceContact {
	const ofKind = (kind: string) => rows.filter(row => row.kind == kind);
	const written = (kind: string) => ofKind(kind).filter(row => row.data[0]?.trim());

	const name = ofKind(kinds.name)[0]?.data ?? [];
	const organization = ofKind(kinds.organization)[0]?.data ?? [];
	const events = written(kinds.event);
	const birthday = parseDate(events.find(row => row.data[1] == birthdayType)?.data[0]);
	const notes = written(kinds.note).map(row => row.data[0]!.trim());
	const hasNames = name.slice(1, 6).some(part => part?.trim());

	return {
		display: hasNames ? null : clean(name[0]),
		givenName: clean(name[1]),
		surname: clean(name[2]),
		prefix: clean(name[3]),
		givenName2: clean(name[4]),
		suffix: clean(name[5]),
		nickname: clean(written(kinds.nickname)[0]?.data[0]),
		company: clean(organization[0]),
		jobTitle: clean(organization[3]),
		department: clean(organization[4]),
		notes: notes.join('\n') || null,
		birthYear: birthday?.year ?? null,
		birthMonth: birthday?.month ?? null,
		birthDay: birthday?.day ?? null,
		phones: distinct<Phone>(
			written(kinds.phone).map(({ data, isPrimary }) => ({
				...parsePhone(data[0]!),
				label: labelOf(phoneTypes, data[1], data[2]),
				isDefault: !!isPrimary,
			})),
			dialedNumber
		),
		emails: distinct<Email>(
			written(kinds.email).map(({ data, isPrimary }) => ({
				email: data[0]!.trim(),
				label: labelOf(emailTypes, data[1], data[2]),
				isDefault: !!isPrimary,
			})),
			item => item.email
		),
		addresses: distinct(ofKind(kinds.address).map(parseAddress), item => JSON.stringify({ ...item, isDefault: false })),
		urls: [...new Set(written(kinds.website).map(row => parseWebsite(row.data[0]!.trim())))],
		dates: events
			.filter(row => row.data[1] != birthdayType)
			.flatMap(({ data }) => {
				const date = parseDate(data[0]);
				return date ? { ...date, label: labelOf(eventTypes, data[1], data[2]) } : [];
			}),
	};
}

const lists = ['phones', 'emails', 'addresses', 'urls', 'dates'] as const;

const birthday = ['birthYear', 'birthMonth', 'birthDay'] as const;

const nameParts = ['prefix', 'givenName', 'givenName2', 'surname', 'suffix'] as const;

const texts = [...nameParts, 'nickname', 'company', 'jobTitle', 'department', 'notes'] as const;

/** Identifies an item of a list whether or not it is the default */
function identity(item: unknown): string {
	return JSON.stringify(typeof item == 'object' ? { ...item, isDefault: undefined } : item);
}

/** The items a contact doesn't have yet, none of which replace its default one */
function newItems<T extends { isDefault: boolean }>(current: T[], added: T[], key: (item: T) => string): T[] {
	const known = new Set(current.map(key));
	return added.filter(item => !known.has(key(item))).map(item => ({ ...item, isDefault: item.isDefault && !current.length }));
}

/** Adds details to a contact, without replacing any it has. */
export function withDetails(contact: Contact, details: DeviceContact): Init {
	const isNamed = contact.display || nameParts.some(key => contact[key]);
	const added = pick(details, 'nickname', 'company', 'jobTitle', 'department', ...(isNamed ? [] : (['display', ...nameParts] as const)));

	return {
		...contact,
		...Object.fromEntries(Object.entries(added).map(([key, value]) => [key, contact[key as keyof typeof added] || value])),
		...(contact.birthMonth ? {} : pick(details, ...birthday)),
		notes: [...new Set([contact.notes, details.notes])].filter(Boolean).join('\n') || null,
		phones: [...contact.phones, ...newItems(contact.phones, details.phones, dialedNumber)],
		emails: [...contact.emails, ...newItems(contact.emails, details.emails, ({ email }) => email.toLowerCase())],
		addresses: [...contact.addresses, ...newItems(contact.addresses, details.addresses, format.address)],
		urls: [...new Set([...contact.urls, ...details.urls])],
		dates: [...new Map([...contact.dates, ...details.dates].map(date => [identity(date), date])).values()],
	};
}

function sameItems(first: unknown[], second: unknown[]): boolean {
	const written = (items: unknown[]) => JSON.stringify(items.map(item => JSON.stringify(item)).sort());
	return written(first) == written(second);
}

/**
 * Applies what was changed on the device to a contact, leaving alone what wasn't and what Android can't store.
 * @param base The contact as it was last written to the device
 * @param rows The contact as it is on the device now
 * @returns `null` when nothing was changed
 */
export function mergeRows(current: Contact, base: Contact, rows: Row[]): Init | null {
	const before = contactFrom(rowsOf(base, () => undefined));
	const after = contactFrom(rows);
	const changes: Partial<DeviceContact> = {};

	for (const key of texts) if (before[key] !== after[key]) changes[key] = after[key];

	const written = rows.find(row => row.kind == kinds.name)?.data[0];
	if (!nameParts.some(key => base[key])) {
		// Android splits a name without parts into them
		if (written == base.display) for (const key of nameParts) delete changes[key];
		else changes.display = after.display;
	}

	if (birthday.some(key => before[key] !== after[key])) for (const key of birthday) changes[key] = after[key];

	for (const key of lists) {
		if (sameItems(before[key], after[key])) continue;
		const isAligned = before[key].length == base[key].length;
		const previous = new Map(isAligned ? before[key].map((item, i) => [identity(item), base[key][i]]) : []);
		const items = after[key].map(item => {
			const existing = previous.get(identity(item));
			if (!existing || typeof existing != 'object') return existing ?? item;
			return 'isDefault' in existing ? { ...existing, isDefault: (item as Email).isDefault } : existing;
		});
		Object.assign(changes, { [key]: items });
	}

	return Object.keys(changes).length ? { ...current, ...changes } : null;
}
