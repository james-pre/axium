import { fetchAPI } from '@axium/client/requests';
import type { SyncStore } from '@axium/client/sync';
import type { AccountInfo } from '@axium/mobile/account';
import type { Task, TaskInit, TaskList, TaskListInit, TaskListUpdate } from '@axium/tasks/common';
import type { WithRequired } from 'utilium';
import { taskSync } from './sync';

export type ListWithTasks = WithRequired<TaskList, 'tasks'>;

export type TaskChanges = Omit<TaskInit, 'listId'>;

export const store = $state<{ lists: ListWithTasks[]; selected: string | null; ready: boolean }>({
	lists: [],
	selected: null,
	ready: false,
});

let sync: SyncStore | undefined;

/** Tasks changed on the device that the server has not confirmed yet, by ID */
const unconfirmed = new Map<string, Task>();

/** Sends a change to the server, which the sync indicator shows as uploading */
function write<T>(change: () => Promise<T>): Promise<T> {
	return sync ? sync.write(change) : change();
}

function syncedLists(): ListWithTasks[] {
	return (sync?.get('task_lists') ?? []).map(list => ({ ...list, tasks: list.tasks ?? [] }));
}

function render(): void {
	store.lists = syncedLists().map(list => ({ ...list, tasks: list.tasks.map(task => unconfirmed.get(task.id) ?? task) }));
	store.ready = !!sync?.ready;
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

/** Saves a list as the server returned it, so it is kept while offline. */
function saveList(listId: string, change: (list: ListWithTasks) => ListWithTasks): void {
	const list = syncedLists().find(list => list.id == listId);
	if (list) sync?.put('task_lists', change(list));
}

function saveTask(task: Task): void {
	saveList(task.listId, list => ({ ...list, tasks: list.tasks.map(other => (other.id == task.id ? task : other)) }));
}

export function findTask(id: string): Task | undefined {
	for (const list of store.lists) {
		const task = list.tasks.find(task => task.id == id);
		if (task) return task;
	}
}

/** Shows `changes` right away, then saves them, undoing them if the server refuses. */
export async function updateTask(task: Task, changes: TaskChanges): Promise<void> {
	const changed = { ...task, ...changes } as Task;
	unconfirmed.set(task.id, changed);
	render();

	try {
		saveTask(await write(() => fetchAPI('PATCH', 'tasks/:id', changes, task.id)));
	} finally {
		if (unconfirmed.get(task.id) === changed) unconfirmed.delete(task.id);
		render();
	}
}

export async function addTask(listId: string, init: TaskChanges): Promise<Task> {
	const task = await write(() => fetchAPI('PUT', 'task_lists/:id', init, listId));
	saveList(listId, list => ({ ...list, tasks: [...list.tasks.filter(other => other.id != task.id), task] }));
	return task;
}

/** The IDs of a task and all of its subtasks */
function withSubtasks(tasks: Task[], id: string): Set<string> {
	const ids = new Set([id]);
	for (let added = true; added;) {
		added = false;
		for (const task of tasks) {
			if (!task.parentId || !ids.has(task.parentId) || ids.has(task.id)) continue;
			ids.add(task.id);
			added = true;
		}
	}
	return ids;
}

export async function deleteTask(task: Task): Promise<void> {
	await write(() => fetchAPI('DELETE', 'tasks/:id', {}, task.id));
	saveList(task.listId, list => {
		const removed = withSubtasks(list.tasks, task.id);
		return { ...list, tasks: list.tasks.filter(other => !removed.has(other.id)) };
	});
}

export async function createList(userId: string, init: TaskListInit): Promise<void> {
	const list = await write(() => fetchAPI('PUT', 'users/:id/task_lists', init, userId));
	sync?.put('task_lists', { ...list, tasks: [] });
	store.selected = list.id;
}

export async function updateList(list: ListWithTasks, changes: TaskListInit): Promise<void> {
	const updated = await write(() => fetchAPI('PATCH', 'task_lists/:id', changes, list.id));
	saveList(list.id, current => ({ ...current, ...updated, tasks: current.tasks }));
}

export async function deleteList(list: ListWithTasks): Promise<void> {
	await write(() => fetchAPI('DELETE', 'task_lists/:id', {}, list.id));
	sync?.remove(list.id);
}

export async function listAction(list: ListWithTasks, action: TaskListUpdate['action']): Promise<void> {
	await write(() => fetchAPI('POST', 'task_lists/:id', { action }, list.id));
	saveList(list.id, current => ({
		...current,
		tasks:
			action == 'delete_completed'
				? current.tasks.filter(task => !task.completed)
				: current.tasks.map(task => ({ ...task, completed: false })),
	}));
}
