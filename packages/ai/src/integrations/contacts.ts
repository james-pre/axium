import * as format from '@axium/contacts/client/format';
import type { Contact, Init, Phone } from '@axium/contacts/common';
import * as z from 'zod';
import * as tools from '../tools.js';

/** The most contacts given in full */
const maxDetailed = 5;

const maxListed = 50;

const Id = z.uuid().describe("The contact's ID, from find_contacts");
const Text = z.string().max(100);

const fields = {
	givenName: Text.optional(),
	surname: Text.optional(),
	nickname: Text.optional(),
	company: Text.optional(),
	jobTitle: Text.optional(),
	birthday: z.string().max(10).optional().describe('e.g. 1990-05-03, or 05-03 without a year'),
	emails: z
		.string()
		.max(255)
		.refine(address => z.email().safeParse(address).success, 'Not an email address')
		.array()
		.max(20)
		.optional(),
	phones: z.string().max(30).array().max(20).optional().describe('e.g. "+1 555 123 4567", with a space after the country code'),
	notes: z.string().max(1000).optional(),
};

const Fields = z.object(fields);

function withLabel(value: string, label?: string | null): string {
	return label ? `${value} (${label})` : value;
}

function birthday({ birthYear, birthMonth, birthDay }: Contact): string | undefined {
	if (!birthMonth || !birthDay) return birthYear ? String(birthYear) : undefined;
	const day = [birthMonth, birthDay].map(part => String(part).padStart(2, '0')).join('-');
	return birthYear ? `${String(birthYear).padStart(4, '0')}-${day}` : day;
}

function summary(contact: Contact) {
	return {
		id: contact.id,
		name: format.name(contact),
		company: contact.company ?? undefined,
		email: contact.emails.find(email => email.isDefault)?.email,
	};
}

function details(contact: Contact) {
	const { givenName, surname, nickname, company, jobTitle, department, notes } = contact;
	const lists = {
		emails: contact.emails.map(({ email, label }) => withLabel(email, label)),
		phones: contact.phones.map(phone => withLabel(format.phone(phone), phone.label)),
		addresses: contact.addresses.map(address => withLabel(format.address(address), address.label)),
		dates: contact.dates.map(date => withLabel(format.date(date), date.label)),
		urls: contact.urls,
		other: contact.custom.map(({ label, value }) => (label ? `${label}: ${value}` : value)),
	};
	return {
		id: contact.id,
		name: format.name(contact),
		...Object.fromEntries(
			Object.entries({ givenName, surname, nickname, company, jobTitle, department, birthday: birthday(contact), notes }).filter(
				([, value]) => value
			)
		),
		...Object.fromEntries(Object.entries(lists).filter(([, values]) => values.length)),
	};
}

function parsePhone(input: string): Pick<Phone, 'country' | 'number'> {
	const [, country, rest] = /^\+(1(?=\d)|\d{1,3}(?=\D))(.+)$/.exec(input.trim()) ?? [];
	if (input.trim().startsWith('+') && !country) throw new Error(`Put a space after the country code of "${input}"`);
	const digits = (rest ?? input).replaceAll(/\D/g, '');
	if (!Number(digits)) throw new Error(`"${input}" is not a phone number`);
	return { country: country ? Number(country) : null, number: BigInt(digits) };
}

/** Fields as they are saved, where the details of emails and phone numbers that stay are kept */
function toChanges({ birthday, emails, phones, ...text }: z.infer<typeof Fields>, contact?: Contact): Partial<Init> {
	const changes: Partial<Init> = Object.fromEntries(Object.entries(text).map(([key, value]) => [key, value || null]));

	if (birthday !== undefined) {
		const [, year, month, day] = /^(?:(\d{4})-)?(\d{2})-(\d{2})$/.exec(birthday) ?? [];
		if (birthday && !month) throw new Error(`"${birthday}" is not a birthday like 1990-05-03 or 05-03`);
		changes.birthYear = year ? Number(year) : null;
		changes.birthMonth = month ? Number(month) : null;
		changes.birthDay = day ? Number(day) : null;
	}

	if (emails) {
		const kept = contact?.emails ?? [];
		changes.emails = emails.map(
			email => kept.find(known => known.email.toLowerCase() == email.toLowerCase()) ?? { email, isDefault: false }
		);
	}

	if (phones) {
		const kept = contact?.phones ?? [];
		changes.phones = phones.map(input => {
			const phone = parsePhone(input);
			return kept.find(known => known.number == phone.number) ?? { ...phone, isDefault: false };
		});
	}

	return changes;
}

tools.add({
	name: 'find_contacts',
	description: `Finds the user's contacts by name, nickname, company, email, phone number or notes. When at most ${maxDetailed} match, everything saved about them is given.`,
	environment: 'account',
	access: 'read',
	input: z.object({
		query: z.string().max(100).optional().describe('Words that must all appear; leave out to list everyone'),
	}),
	async run({ query = '' }, { api, userId }) {
		const words = query.toLowerCase().split(/\s+/).filter(Boolean);
		const found = (await api('GET', 'users/:id/contacts', {}, userId))
			.filter(contact => {
				const { nickname, givenName, surname, company, notes, emails, phones } = contact;
				const text = [format.name(contact), nickname, givenName, surname, company, notes, ...emails.map(({ email }) => email)]
					.filter(Boolean)
					.join('\n')
					.toLowerCase();
				const numbers = phones.map(({ country, number }) => `${country ?? ''}${number}`);
				return words.every(word => {
					const digits = word.replaceAll(/[+().-]/g, '');
					return text.includes(word) || (/^\d{3,}$/.test(digits) && numbers.some(number => number.includes(digits)));
				});
			})
			.sort((first, second) => format.name(first).localeCompare(format.name(second)));

		if (found.length <= maxDetailed) return found.map(details);
		return {
			contacts: found.slice(0, maxListed).map(summary),
			...(found.length > maxListed && { more: `${found.length - maxListed} more match; use a longer query` }),
		};
	},
});

tools.add({
	name: 'create_contact',
	description: 'Adds a contact. Search first to avoid adding someone twice.',
	environment: 'account',
	access: 'write',
	approval: 'allow',
	input: Fields,
	async run(init, { api, userId }) {
		const changes = toChanges(init);
		if (!Object.values(changes).some(value => (Array.isArray(value) ? value.length : value)))
			throw new Error('The contact would be empty');
		const empty = { urls: [], emails: [], addresses: [], phones: [], dates: [], relationships: [], custom: [] };
		return details(await api('PUT', 'users/:id/contacts', { ...empty, ...changes }, userId));
	},
});

tools.add({
	name: 'update_contact',
	description:
		'Changes a contact. Only the given fields change, and an empty value removes one. `emails` and `phones` replace the whole list, so include the ones to keep.',
	environment: 'account',
	access: 'write',
	input: z.object({ id: Id, ...fields }),
	async run({ id, ...init }, { api }) {
		const contact = await api('GET', 'contacts/:id', {}, id);
		return details(await api('PATCH', 'contacts/:id', { ...contact, ...toChanges(init, contact) }, id));
	},
});

tools.add({
	name: 'delete_contact',
	description: 'Deletes a contact permanently.',
	environment: 'account',
	access: 'write',
	approval: 'ask',
	input: z.object({ id: Id }),
	async run({ id }, { api }) {
		const contact = await api('DELETE', 'contacts/:id', {}, id);
		return { deleted: { id: contact.id, name: format.name(contact) } };
	},
});
