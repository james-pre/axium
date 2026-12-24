import type { SyncStore } from '@axium/client/sync';
import type { AccountInfo } from '@axium/mobile/account';
import { taskLists, type ListWithTasks } from '@axium/tasks/client/sync';
import { taskSync } from './sync';

export const store = $state<{ lists: ListWithTasks[]; selected: string | null; ready: boolean }>({
	lists: [],
	selected: null,
	ready: false,
});

/** The sync store of the account that was opened */
export let sync: SyncStore;

function render(): void {
	store.lists = taskLists(sync);
	store.ready = sync.ready;
	if (!store.lists.some(list => list.id == store.selected)) store.selected = store.lists[0]?.id ?? null;
}

/**
 * Shows the account's task lists, starting with the ones saved on the device.
 * @returns a function that stops showing changes
 */
export function openLists(account: AccountInfo): () => void {
	sync = taskSync(account);
	render();
	return sync.onChange(render);
}
