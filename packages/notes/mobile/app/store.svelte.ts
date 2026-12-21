import { fetchAPI } from '@axium/client/requests';
import type { SyncStore } from '@axium/client/sync';
import type { AccountInfo } from '@axium/mobile/account';
import type { Note, NoteInit } from '@axium/notes/common';
import { noteSync } from './sync';

export type NoteChanges = Partial<NoteInit>;

export const store = $state<{ notes: Note[]; ready: boolean }>({ notes: [], ready: false });

let sync: SyncStore | undefined;

/** Notes changed on the device that the server has not confirmed yet, by ID */
const unconfirmed = new Map<string, Note>();

function write<T>(change: () => Promise<T>): Promise<T> {
	return sync ? sync.write(change) : change();
}

function render(): void {
	store.notes = (sync?.get('notes') ?? []).map(note => unconfirmed.get(note.id) ?? note);
	store.ready = !!sync?.ready;
}

/** Shows the account's notes, starting with the ones saved on the device.
 * @returns a function that stops showing changes
 */
export function openNotes(account: AccountInfo): () => void {
	sync = noteSync(account);
	render();
	return sync.onChange(render);
}

/** Every field the server keeps, so patching one never clears the others */
function initOf(note: Note): NoteInit {
	return { title: note.title, content: note.content ?? null, labels: note.labels ?? [], pinned: note.pinned ?? false };
}

function saveNote(note: Note): void {
	sync?.put('notes', note);
}

/** Shows `changes` right away, then saves them, undoing them if the server refuses. */
export async function updateNote(note: Note, changes: NoteChanges): Promise<void> {
	const current = store.notes.find(other => other.id == note.id) ?? note;
	const changed = { ...current, ...changes } as Note;
	unconfirmed.set(note.id, changed);
	render();

	try {
		saveNote(await write(() => fetchAPI('PATCH', 'notes/:id', initOf(changed), note.id)));
	} finally {
		if (unconfirmed.get(note.id) === changed) unconfirmed.delete(note.id);
		render();
	}
}

/** Creates an empty note, which the editor opens so the user can fill it in. */
export async function createNote(userId: string): Promise<Note> {
	const note = await write(() => fetchAPI('PUT', 'users/:id/notes', { title: '' }, userId));
	saveNote(note);
	return note;
}

export async function deleteNote(note: Note): Promise<void> {
	await write(() => fetchAPI('DELETE', 'notes/:id', {}, note.id));
	sync?.remove(note.id);
}
