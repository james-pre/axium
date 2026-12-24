import type { SyncStore } from '@axium/client/sync';
import type { AccountInfo } from '@axium/mobile/account';
import type { Note } from '@axium/notes/common';
import { noteSync } from './sync';

export const store = $state<{ notes: Note[]; ready: boolean }>({ notes: [], ready: false });

/** The sync store of the account that was opened */
export let sync: SyncStore;

function render(): void {
	store.notes = sync.get('notes');
	store.ready = sync.ready;
}

/**
 * Shows the account's notes, starting with the ones saved on the device.
 * @returns a function that stops showing changes
 */
export function openNotes(account: AccountInfo): () => void {
	sync = noteSync(account);
	render();
	return sync.onChange(render);
}
