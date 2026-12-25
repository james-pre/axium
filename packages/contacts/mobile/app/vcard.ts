import { addressTypes, birthdayType, emailTypes, eventTypes, kinds, phoneTypes, typeColumns, type Row } from './rows';

/** A contact in a vCard file, described the way Android stores contacts */
export interface VCard {
	name: string;
	rows: Row[];
	photo: Uint8Array | null;
}

interface Property {
	name: string;
	/** Parameters by lowercase name. Old files leave out the name of types. */
	parameters: Map<string, string[]>;
	value: string;
}

function parseProperty(line: string): Property | null {
	const match = /^(?:[\w-]+\.)?([\w-]+)((?:;(?:"[^"]*"|[^:;"])*)*):(.*)$/s.exec(line);
	if (!match) return null;
	const [, name, written, value] = match;

	const parameters = new Map<string, string[]>();
	for (const parameter of written.split(';').slice(1)) {
		const [key, setting] = parameter.includes('=') ? parameter.split('=') : ['type', parameter];
		const values = setting.replaceAll('"', '').split(',').filter(Boolean);
		parameters.set(key.toLowerCase(), [...(parameters.get(key.toLowerCase()) ?? []), ...values]);
	}

	return { name: name.toUpperCase(), parameters, value: decode(value, parameters) };
}

function hasType({ parameters }: Property, type: string): boolean {
	const written = parameters.get('type') ?? [];
	return written.some(value => value.toLowerCase() == type);
}

/** Decodes the value of a property from version 2.1, where text that isn't ASCII is encoded. */
function decode(value: string, parameters: Map<string, string[]>): string {
	const encoding = parameters.get('encoding')?.[0] ?? parameters.get('type')?.find(type => /^quoted-printable$/i.test(type));
	if (encoding?.toLowerCase() != 'quoted-printable') return value;
	const escaped = value.replaceAll('%', '%25').replaceAll(/=([\dA-F]{2})/gi, '%$1');
	try {
		return decodeURIComponent(escaped);
	} catch {
		return value;
	}
}

/** Splits a value into its parts, without what escapes separators and line breaks in them. */
function partsOf(value: string, separator: string = ';'): string[] {
	const parts = [''];
	for (let i = 0; i < value.length; i++) {
		if (value[i] == separator) parts.push('');
		else if (value[i] != '\\') parts[parts.length - 1] += value[i];
		else parts[parts.length - 1] += /n/i.test(value[++i] ?? '') ? '\n' : (value[i] ?? '');
	}
	return parts.map(part => part.trim());
}

function textOf(value: string): string {
	return partsOf(value, '').join('');
}

const ignoredTypes = ['pref', 'voice', 'internet', 'x-internet', 'msg', 'text', 'postal', 'parcel', 'dom', 'intl'];

function labelOf(property: Property): string | null {
	const place = ['home', 'work'].find(type => hasType(property, type));
	if (hasType(property, 'fax')) return place ? place + ' fax' : 'fax';
	if (hasType(property, 'cell')) return 'mobile';
	return property.parameters.get('type')?.find(type => !ignoredTypes.includes(type.toLowerCase())) ?? null;
}

function isPreferred(property: Property): boolean {
	return hasType(property, 'pref') || property.parameters.has('pref');
}

function photoOf({ parameters, value }: Property): Uint8Array | null {
	const isEncoded = parameters.has('encoding') || /^(base64|b)$/i.test(parameters.get('type')?.join() ?? '');
	const data = /^data:[^,]*;base64,(.*)$/s.exec(value)?.[1] ?? (isEncoded ? value : null);
	try {
		return data ? Uint8Array.fromBase64(data) : null;
	} catch {
		return null;
	}
}

function parseCard(lines: string[]): VCard {
	const properties = lines.map(parseProperty).filter(property => !!property);
	const all = (name: string) => properties.filter(property => property.name == name && property.value.trim());
	const first = (name: string) => all(name)[0]?.value ?? '';

	const name = textOf(first('FN'));
	const [surname, givenName, givenName2, prefix, suffix] = partsOf(first('N'));
	const [company, department] = partsOf(first('ORG'));

	const rows: Row[] = [
		{ kind: kinds.name, data: [name, givenName, surname, prefix, givenName2, suffix] },
		{ kind: kinds.nickname, data: [textOf(first('NICKNAME'))] },
		{ kind: kinds.organization, data: [company, null, null, textOf(first('TITLE')), department] },
		...all('TEL').map(property => ({
			kind: kinds.phone,
			data: [textOf(property.value).replace(/^tel:/i, ''), ...typeColumns(phoneTypes, labelOf(property))],
			isPrimary: isPreferred(property),
		})),
		...all('EMAIL').map(property => ({
			kind: kinds.email,
			data: [textOf(property.value), ...typeColumns(emailTypes, labelOf(property))],
			isPrimary: isPreferred(property),
		})),
		...all('ADR').map(property => {
			const [box, extended, street, city, region, postalCode, country] = partsOf(property.value);
			const lines = [street, extended, box].filter(Boolean).join('\n');
			const type = typeColumns(addressTypes, labelOf(property));
			return {
				kind: kinds.address,
				data: [null, ...type, lines, null, null, city, region, postalCode, country],
				isPrimary: isPreferred(property),
			};
		}),
		...all('URL').map(({ value }) => ({ kind: kinds.website, data: [textOf(value)] })),
		...all('NOTE').map(({ value }) => ({ kind: kinds.note, data: [textOf(value)] })),
		...all('BDAY').map(({ value }) => ({ kind: kinds.event, data: [value, birthdayType] })),
		...all('ANNIVERSARY').map(property => ({
			kind: kinds.event,
			data: [property.value, ...typeColumns(eventTypes, labelOf(property) ?? 'anniversary')],
		})),
	];

	const [photo] = all('PHOTO');
	return { name: name || [givenName, surname].filter(Boolean).join(' '), rows, photo: photo ? photoOf(photo) : null };
}

/** Joins the lines that long values were split into. */
function unfold(content: string): string[] {
	if (/^VERSION:2\.1/im.test(content)) content = content.replaceAll(/=\r?\n(?=[^\r\n])/g, '');
	return content
		.replaceAll(/\r?\n[ \t]/g, '')
		.split(/\r?\n/)
		.filter(Boolean);
}

/** Reads the contacts in a vCard file. */
export function parseVCards(content: string): VCard[] {
	const cards: string[][] = [];
	for (const line of unfold(content)) {
		if (/^BEGIN:VCARD/i.test(line)) cards.push([]);
		else if (!/^END:VCARD/i.test(line)) cards.at(-1)?.push(line);
	}
	return cards.map(parseCard);
}
