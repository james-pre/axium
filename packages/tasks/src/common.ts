import { $API, AccessControl, appPreferences } from '@axium/core';
import type { PushNotification } from '@axium/core/notifications';
import * as zt from '@james-pre/zod-temporal';
import * as locales from '@james-pre/locales';
import { text } from '@james-pre/locales';
import * as z from 'zod';

export const TaskInit = z.object({
	summary: z.string().max(100).optional(),
	description: z.string().max(500).nullish(),
	listId: z.uuid(),
	parentId: z.uuid().nullish(),
	completed: z.boolean().optional(),
	/** When the task is due; all-day due dates are midnight UTC on that day */
	due: z.coerce.date().nullish(),
	/** Whether the task is due on a day rather than at a time */
	dueAllDay: z.boolean().optional(),
});
export type TaskInit = z.infer<typeof TaskInit>;

export const Task = TaskInit.extend({
	id: z.uuid(),
	created: z.coerce.date(),
	dueAllDay: z.boolean(),
});

export interface Task extends z.infer<typeof Task> {}

export type TaskTreeStatus = 'completed' | 'pending' | null;

export interface TaskTreeNode {
	task: Task;
	subtasks: TaskTreeNode[];
	all: TaskTreeStatus;
	completion: number;
}

function computeStats(node: TaskTreeNode, force: boolean = false): void {
	if (node.all && node.completion !== undefined && !force) return;

	let all: TaskTreeStatus = node.task.completed ? 'completed' : 'pending',
		completion = node.subtasks.length ? 0 : node.task.completed ? 1 : 0;

	for (const sub of node.subtasks) {
		computeStats(sub, force);
		if (!sub.all || sub.all !== all) all = null;
		completion += sub.completion / node.subtasks.length;
	}

	node.all = all;
	node.completion = completion;
}

export function buildTaskTree(tasks: Task[]): TaskTreeNode[] {
	const nodes = new Map<string, TaskTreeNode>();
	const roots: TaskTreeNode[] = [];

	for (const task of tasks) nodes.set(task.id, { task, subtasks: [], all: null, completion: 0 });

	for (const task of tasks) {
		const node = nodes.get(task.id)!;
		if (task.parentId) nodes.get(task.parentId)?.subtasks.push(node);
		else roots.push(node);
	}

	for (const node of roots) computeStats(node);

	return roots;
}

export const TaskListInit = z.object({
	name: z.string().min(1).max(50),
	description: z.string().max(500).nullish(),
});
export type TaskListInit = z.infer<typeof TaskListInit>;

export const TaskListUpdate = z.object({
	action: z.literal(['mark_all_pending', 'delete_completed']),
});
export type TaskListUpdate = z.infer<typeof TaskListUpdate>;

export const TaskList = TaskListInit.extend({
	id: z.uuid(),
	userId: z.uuid(),
	created: z.coerce.date(),
	tasks: Task.array().optional(),
	isShared: z.boolean(),
	acl: AccessControl.array(),
});

export interface TaskList extends z.infer<typeof TaskList> {}

export const TasksPreferences = z
	.object({
		show_completed_subtasks: z
			.literal(['inline', 'mirror'])
			.default('inline')
			.register(locales.zod, { prefix: 'tasks.show_completed_subtasks' }),
		/** Whether to get push notifications when tasks are due */
		reminders: z.boolean().default(true),
		/** When to be reminded of tasks due on a day, in the home time zone */
		reminder_time: zt.plainTime().prefault('09:00'),
		/** Whether to also be reminded of tasks in lists shared with you */
		shared_reminders: z.boolean().default(false),
	})
	.register(locales.zod, { prefix: 'tasks.preferences' });
export interface TasksPreferences extends z.infer<typeof TasksPreferences> {}

appPreferences.set('tasks', TasksPreferences);

import type {} from '@axium/core/apps';
declare module '@axium/core/apps' {
	interface $AppPreferences {
		tasks: typeof TasksPreferences;
	}
}

const TasksAPI = {
	'users/:id/task_lists': {
		GET: TaskList.required({ tasks: true }).array(),
		PUT: [TaskListInit.extend({ id: z.uuid().optional() }), TaskList],
	},
	'task_lists/:id': {
		GET: TaskList.required({ tasks: true }),
		PATCH: [TaskListInit, TaskList],
		POST: [TaskListUpdate, z.unknown()],
		PUT: [TaskInit.omit({ listId: true }).extend({ id: z.uuid().optional() }), Task],
		DELETE: TaskList,
	},
	'tasks/:id': {
		PATCH: [TaskInit.omit({ listId: true }), Task],
		DELETE: Task,
	},
} as const;

type TasksAPI = typeof TasksAPI;

declare module '@axium/core/api' {
	export interface $API extends TasksAPI {}
}

Object.assign($API, TasksAPI);

/** The due date stored for a task due on `date` */
export function allDayDue(date: Temporal.PlainDate): Date {
	return new Date(date.toZonedDateTime('UTC').epochMilliseconds);
}

/** The day a task is due, in `timeZone` for tasks due at a time */
export function dueDate(task: Pick<Task, 'due' | 'dueAllDay'>, timeZone: string): Temporal.PlainDate | null {
	if (!task.due) return null;
	return task.due
		.toTemporalInstant()
		.toZonedDateTimeISO(task.dueAllDay ? 'UTC' : timeZone)
		.toPlainDate();
}

export function isOverdue(task: Pick<Task, 'due' | 'dueAllDay' | 'completed'>, timeZone: string): boolean {
	if (!task.due || task.completed) return false;
	if (!task.dueAllDay) return task.due.getTime() < Date.now();
	return Temporal.PlainDate.compare(dueDate(task, timeZone)!, Temporal.Now.plainDateISO(timeZone)) < 0;
}

/** When a task is due, relative to today where that is shorter, e.g. "Today", "Tomorrow, 3:00 PM" or "Mon, Dec 21" */
export function formatDue(task: Pick<Task, 'due' | 'dueAllDay'>, timeZone: string): string {
	const date = dueDate(task, timeZone);
	if (!date) return '';

	const today = Temporal.Now.plainDateISO(timeZone);
	const days = today.until(date, { largestUnit: 'days' }).days;
	const day =
		days == 0
			? text('tasks.due.today')
			: days == 1
				? text('tasks.due.tomorrow')
				: days == -1
					? text('tasks.due.yesterday')
					: date.toLocaleString(undefined, {
							weekday: 'short',
							month: 'short',
							day: 'numeric',
							year: date.year == today.year ? undefined : 'numeric',
						});

	if (task.dueAllDay) return day;
	const time = task
		.due!.toTemporalInstant()
		.toZonedDateTimeISO(timeZone)
		.toLocaleString(undefined, { hour: 'numeric', minute: '2-digit' });
	return `${day}, ${time}`;
}

/** When to remind someone of a task: when it is due, or at their reminder time on the day an all-day task is due */
export function reminderTime(
	task: Pick<Task, 'due' | 'dueAllDay'>,
	preferences: Pick<TasksPreferences, 'reminder_time'>,
	timeZone: string
): Temporal.Instant | null {
	if (!task.due) return null;
	if (!task.dueAllDay) return task.due.toTemporalInstant();
	return dueDate(task, timeZone)!.toZonedDateTime({ timeZone, plainTime: preferences.reminder_time }).toInstant();
}

/** Reminders for the same task replace each other */
export function reminderTag(taskId: string): string {
	return 'tasks.reminder:' + taskId;
}

export interface ReminderTask extends Pick<Task, 'id' | 'listId' | 'summary' | 'dueAllDay'> {
	due: Date;
}

/** The notification reminding someone of a task, sent at `time` */
export function reminderNotification(task: ReminderTask, listName: string, time: Temporal.Instant, timeZone: string): PushNotification {
	return {
		title: task.summary || text('tasks.mobile.untitled'),
		body: [
			task.dueAllDay ? formatDue(task, timeZone) : text('tasks.reminder.due_now'),
			text('tasks.reminder.in_list', { list: listName }),
		].join('\n'),
		url: '/tasks/' + task.listId,
		tag: reminderTag(task.id),
		timestamp: time.epochMilliseconds,
	};
}
