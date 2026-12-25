import { fetchAPI } from '@axium/client/requests';
import { defineChange, deleted, saved, schemas, type SyncStore } from '@axium/client/sync';
import * as z from 'zod';
import { Note, NoteInit } from '../common.js';

declare module '@axium/client/sync' {
	interface $Objects {
		notes: Note;
	}
}

schemas.set('notes', Note);

/** The types a sync store needs for the functions here */
export const syncedTypes = ['notes'];

/** Without defaults, so only fields that are changed are included */
const NoteChanges = z.object({
	title: NoteInit.shape.title.optional(),
	content: NoteInit.shape.content,
	labels: NoteInit.shape.labels.unwrap().optional(),
	pinned: NoteInit.shape.pinned.unwrap().optional(),
});
export type NoteChanges = z.infer<typeof NoteChanges>;

const create = defineChange('notes.create', {
	input: z.object({ id: z.uuid(), userId: z.uuid(), init: NoteInit }),
	apply(objects, { id, userId, init }, time) {
		objects.put('notes', { ...init, id, userId, created: time, modified: time, acl: [] });
	},
	async send({ id, userId, init }) {
		const note = await fetchAPI('PUT', 'users/:id/notes', { ...init, id }, userId);
		return { ...saved('notes', note), id: note.id };
	},
});

const update = defineChange('notes.update', {
	input: z.object({ id: z.uuid(), changes: NoteChanges }),
	apply(objects, { id, changes }, modified) {
		const note = objects.find('notes', id);
		if (note) objects.put('notes', { ...note, ...changes, modified });
	},
	async send({ id, changes }, objects) {
		const current = objects.find('notes', id) ?? (await fetchAPI('GET', 'notes/:id', {}, id));
		return saved('notes', await fetchAPI('PATCH', 'notes/:id', { ...current, ...changes }, id));
	},
	merge(previous, next) {
		if (previous.id == next.id) return { id: next.id, changes: { ...previous.changes, ...next.changes } };
	},
});

const remove = defineChange('notes.delete', {
	input: z.object({ id: z.uuid() }),
	apply: (objects, { id }) => objects.remove(id),
	send: ({ id }) => deleted(fetchAPI('DELETE', 'notes/:id', {}, id), id),
});

/** Creates a note, which is empty by default, returning its ID. */
export async function createNote(sync: SyncStore, userId: string, init: Partial<NoteInit> = {}): Promise<string> {
	const id = crypto.randomUUID();
	await sync.change(create, { id, userId, init: { title: '', labels: [], pinned: false, ...init } });
	return sync.currentId(id);
}

export async function updateNote(sync: SyncStore, id: string, changes: NoteChanges): Promise<void> {
	await sync.change(update, { id, changes });
}

export async function deleteNote(sync: SyncStore, id: string): Promise<void> {
	await sync.change(remove, { id });
}
