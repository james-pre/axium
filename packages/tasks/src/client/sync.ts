import { fetchAPI } from '@axium/client/requests';
import { defineChange, deleted, saved, schemas, type LocalObjects, type SyncStore } from '@axium/client/sync';
import type { WithRequired } from 'utilium';
import * as z from 'zod';
import { TaskInit, TaskList, TaskListInit, TaskListUpdate, type Task } from '../common.js';

declare module '@axium/client/sync' {
	interface $Objects {
		task_lists: TaskList;
	}
}

schemas.set('task_lists', TaskList);

/** The types a sync store needs for the functions here */
export const syncedTypes = ['task_lists'];

export type ListWithTasks = WithRequired<TaskList, 'tasks'>;

export function taskLists(sync: SyncStore): ListWithTasks[] {
	return sync.get('task_lists').map(list => ({ ...list, tasks: list.tasks ?? [] }));
}

const TaskChanges = TaskInit.omit({ listId: true });
export type TaskChanges = z.infer<typeof TaskChanges>;

const TaskReference = z.object({ id: z.uuid(), listId: z.uuid() });

/** Changes the tasks of a list, which are part of it. */
function changeTasks(objects: LocalObjects, listId: string, change: (tasks: Task[]) => Task[]): TaskList | undefined {
	const list = objects.find('task_lists', listId);
	if (!list) return;
	const changed = { ...list, tasks: change(list.tasks ?? []) };
	objects.put('task_lists', changed);
	return changed;
}

/** The result of a change to the tasks of a list */
function savedTasks(objects: LocalObjects, listId: string, change: (tasks: Task[]) => Task[]) {
	const list = changeTasks(objects, listId, change);
	return list ? saved('task_lists', list) : {};
}

/** Leaves out a task and all of its subtasks */
function withoutTask(tasks: Task[], id: string): Task[] {
	const ids = new Set([id]);
	for (let size = 0; size != ids.size;) {
		size = ids.size;
		for (const task of tasks) if (task.parentId && ids.has(task.parentId)) ids.add(task.id);
	}
	return tasks.filter(task => !ids.has(task.id));
}

const createTask = defineChange('tasks.create', {
	input: TaskReference.extend({ init: TaskChanges }),
	apply(objects, { id, listId, init }, created) {
		const task = { summary: '', completed: false, dueAllDay: true, ...init, id, listId, created };
		changeTasks(objects, listId, tasks => [...tasks, task]);
	},
	async send({ id, listId, init }, objects) {
		const task = await fetchAPI('PUT', 'task_lists/:id', { ...init, id }, listId);
		return { ...savedTasks(objects, listId, tasks => [...tasks.filter(other => other.id != task.id), task]), id: task.id };
	},
});

const updateTaskChange = defineChange('tasks.update', {
	input: TaskReference.extend({ changes: TaskChanges }),
	apply(objects, { id, listId, changes }) {
		changeTasks(objects, listId, tasks => tasks.map(task => (task.id == id ? { ...task, ...changes } : task)));
	},
	async send({ id, listId, changes }, objects) {
		const task = await fetchAPI('PATCH', 'tasks/:id', changes, id);
		return savedTasks(objects, listId, tasks => tasks.map(other => (other.id == id ? task : other)));
	},
	merge(previous, next) {
		if (previous.id == next.id) return { ...next, changes: { ...previous.changes, ...next.changes } };
	},
});

const deleteTaskChange = defineChange('tasks.delete', {
	input: TaskReference,
	apply: (objects, { id, listId }) => void changeTasks(objects, listId, tasks => withoutTask(tasks, id)),
	async send({ id, listId }, objects) {
		await deleted(fetchAPI('DELETE', 'tasks/:id', {}, id));
		return savedTasks(objects, listId, tasks => withoutTask(tasks, id));
	},
});

const createListChange = defineChange('tasks.create_list', {
	input: z.object({ id: z.uuid(), userId: z.uuid(), init: TaskListInit }),
	apply(objects, { id, userId, init }, created) {
		objects.put('task_lists', { ...init, id, userId, created, tasks: [], isShared: false, acl: [] });
	},
	async send({ id, userId, init }) {
		const list = await fetchAPI('PUT', 'users/:id/task_lists', { ...init, id }, userId);
		return { ...saved('task_lists', { ...list, tasks: list.tasks ?? [] }), id: list.id };
	},
});

const updateListChange = defineChange('tasks.update_list', {
	input: z.object({ id: z.uuid(), changes: TaskListInit.partial() }),
	apply(objects, { id, changes }) {
		const list = objects.find('task_lists', id);
		if (list) objects.put('task_lists', { ...list, ...changes });
	},
	async send({ id, changes }, objects) {
		const current = objects.find('task_lists', id);
		const { name = '' } = current ?? {};
		const list = await fetchAPI('PATCH', 'task_lists/:id', { name, ...changes }, id);
		return saved('task_lists', { ...list, tasks: current?.tasks ?? [] });
	},
	merge(previous, next) {
		if (previous.id == next.id) return { id: next.id, changes: { ...previous.changes, ...next.changes } };
	},
});

const deleteListChange = defineChange('tasks.delete_list', {
	input: z.object({ id: z.uuid() }),
	apply: (objects, { id }) => objects.remove(id),
	send: ({ id }) => deleted(fetchAPI('DELETE', 'task_lists/:id', {}, id), id),
});

function afterAction(tasks: Task[], action: TaskListUpdate['action'], completed: string[]): Task[] {
	if (action == 'delete_completed') return tasks.filter(task => !completed.includes(task.id));
	return tasks.map(task => (completed.includes(task.id) ? { ...task, completed: false } : task));
}

const listActionChange = defineChange('tasks.list_action', {
	/** Only tasks that were completed when the user chose the action are changed */
	input: TaskListUpdate.extend({ id: z.uuid(), completed: z.uuid().array() }),
	apply: (objects, { id, action, completed }) => void changeTasks(objects, id, tasks => afterAction(tasks, action, completed)),
	async send({ id, action, completed }, objects) {
		const current = objects.find('task_lists', id)?.tasks?.filter(task => task.completed) ?? [];
		if (current.every(task => completed.includes(task.id))) await fetchAPI('POST', 'task_lists/:id', { action }, id);
		else {
			for (const task of current) {
				if (!completed.includes(task.id)) continue;
				if (action == 'delete_completed') await deleted(fetchAPI('DELETE', 'tasks/:id', {}, task.id));
				else await fetchAPI('PATCH', 'tasks/:id', { completed: false }, task.id);
			}
		}
		return savedTasks(objects, id, tasks => afterAction(tasks, action, completed));
	},
});

/** Creates a task, returning its ID. */
export async function addTask(sync: SyncStore, listId: string, init: TaskChanges): Promise<string> {
	const id = crypto.randomUUID();
	await sync.change(createTask, { id, listId, init });
	return sync.currentId(id);
}

export async function updateTask(sync: SyncStore, { id, listId }: Pick<Task, 'id' | 'listId'>, changes: TaskChanges): Promise<void> {
	await sync.change(updateTaskChange, { id, listId, changes });
}

/** Deletes a task and its subtasks. */
export async function deleteTask(sync: SyncStore, { id, listId }: Pick<Task, 'id' | 'listId'>): Promise<void> {
	await sync.change(deleteTaskChange, { id, listId });
}

/** Creates a list, returning its ID. */
export async function createList(sync: SyncStore, userId: string, init: TaskListInit): Promise<string> {
	const id = crypto.randomUUID();
	await sync.change(createListChange, { id, userId, init });
	return sync.currentId(id);
}

export async function updateList(sync: SyncStore, id: string, changes: Partial<TaskListInit>): Promise<void> {
	await sync.change(updateListChange, { id, changes });
}

export async function deleteList(sync: SyncStore, id: string): Promise<void> {
	await sync.change(deleteListChange, { id });
}

/** Changes all of the completed tasks in a list. */
export async function listAction(sync: SyncStore, list: ListWithTasks, action: TaskListUpdate['action']): Promise<void> {
	const completed = list.tasks.filter(task => task.completed).map(task => task.id);
	await sync.change(listActionChange, { id: list.id, action, completed });
}
