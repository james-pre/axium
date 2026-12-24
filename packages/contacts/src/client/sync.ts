import { fetchAPI } from '@axium/client/requests';
import { changedFields, defineChange, deleted, saved, schemas, type SyncStore } from '@axium/client/sync';
import { pick } from 'utilium';
import * as z from 'zod';
import { Contact, Init } from '../common.js';

declare module '@axium/client/sync' {
	interface $Objects {
		contacts: Contact;
	}
}

schemas.set('contacts', Contact);

/** The types a sync store needs for the functions here */
export const syncedTypes = ['contacts'];

/** Without defaults, so only fields that are changed are included */
const Changes = z.object(
	Object.fromEntries(
		Object.entries(Init.shape).map(([key, schema]) => [key, (schema instanceof z.ZodDefault ? schema.unwrap() : schema).optional()])
	)
) as z.ZodType<Partial<Init>>;

const create = defineChange('contacts.create', {
	input: z.object({ id: z.uuid(), userId: z.uuid(), init: Init }),
	apply(objects, { id, userId, init }, time) {
		objects.put('contacts', { ...init, id, userId, createdAt: time, updatedAt: time, hasPicture: false });
	},
	async send({ id, userId, init }) {
		const contact = await fetchAPI('PUT', 'users/:id/contacts', { ...init, id }, userId);
		return { ...saved('contacts', contact), id: contact.id };
	},
});

const update = defineChange('contacts.update', {
	input: z.object({ id: z.uuid(), changes: Changes }),
	apply(objects, { id, changes }, updatedAt) {
		const contact = objects.find('contacts', id);
		if (contact) objects.put('contacts', { ...contact, ...changes, updatedAt });
	},
	async send({ id, changes }, objects) {
		const current = objects.find('contacts', id) ?? (await fetchAPI('GET', 'contacts/:id', {}, id));
		return saved('contacts', await fetchAPI('PATCH', 'contacts/:id', { ...current, ...changes }, id));
	},
	merge(previous, next) {
		if (previous.id == next.id) return { id: next.id, changes: { ...previous.changes, ...next.changes } };
	},
});

const remove = defineChange('contacts.delete', {
	input: z.object({ id: z.uuid() }),
	apply: (objects, { id }) => objects.remove(id),
	send: ({ id }) => deleted(fetchAPI('DELETE', 'contacts/:id', {}, id), id),
});

/** Creates a contact, or updates the one with the ID in `init`. */
export async function saveContact(sync: SyncStore, userId: string, { id, ...init }: Init & { id?: string }): Promise<Contact> {
	const fields = Init.parse(init);

	if (!id) {
		id = crypto.randomUUID();
		await sync.change(create, { id, userId, init: fields });
	} else {
		const current = sync.find('contacts', id);
		const changes = current ? changedFields(pick(current, ...(Object.keys(fields) as (keyof Init)[])), fields) : fields;
		if (Object.keys(changes).length) await sync.change(update, { id, changes });
	}

	return sync.find('contacts', id)!;
}

export async function deleteContact(sync: SyncStore, id: string): Promise<void> {
	await sync.change(remove, { id });
}
