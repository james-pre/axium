import type { UserInternal } from '@axium/core';
import { database } from '@axium/server/database';
import * as jobs from '@axium/server/jobs';
import { notify } from '@axium/server/notifications';
import { sql } from 'kysely';
import { reminderNotification, reminderTime, TasksPreferences, type ReminderTask } from './common.js';

async function preferencesOf(userIds: string[]): Promise<Map<string, TasksPreferences>> {
	const rows = userIds.length
		? await database
				.selectFrom('app_preferences')
				.select(['userId', 'data'])
				.where('appId', '=', 'tasks')
				.where('userId', 'in', userIds)
				.execute()
		: [];

	return new Map(userIds.map(userId => [userId, TasksPreferences.parse(rows.find(row => row.userId == userId)?.data ?? {})]));
}

/** Users a list is shared with by user, role, or tag, but not publicly */
async function sharedWith(listId: string): Promise<string[]> {
	const { rows } = await sql<{ id: string }>`
		SELECT DISTINCT u.id FROM users u
		JOIN acl.task_lists a ON a."itemId" = ${listId} AND a.read
			AND (a."userId" = u.id OR a.role = ANY(u.roles) OR a.tag = ANY(u.tags))
	`.execute(database);
	return rows.map(row => row.id);
}

/** Who to remind of a task in a list: the owner, and people it is shared with who asked for shared reminders */
async function recipients(listId: string, ownerId: string): Promise<string[]> {
	const shared = (await sharedWith(listId)).filter(userId => userId != ownerId);
	const preferences = await preferencesOf([ownerId, ...shared]);
	return [ownerId, ...shared].filter(userId => {
		const preference = preferences.get(userId)!;
		return preference.reminders && (userId == ownerId || preference.shared_reminders);
	});
}

function taskQuery() {
	return database
		.selectFrom('tasks')
		.innerJoin('task_lists', 'task_lists.id', 'tasks.listId')
		.select([
			'tasks.id',
			'tasks.listId',
			'task_lists.name as listName',
			'task_lists.userId as ownerId',
			'tasks.summary',
			'tasks.due',
			'tasks.dueAllDay',
		])
		.where('tasks.completed', '=', false)
		.where('tasks.due', 'is not', null)
		.$narrowType<{ due: Date }>();
}

async function remind(
	userIds: string[],
	task: ReminderTask & { listName: string },
	time: Temporal.Instant,
	timeZone: string
): Promise<void> {
	await notify(userIds, reminderNotification(task, task.listName, time, timeZone));
}

/** Reminds people of a task due at a time, when it is due */
const timed = jobs.define('tasks.reminder', {
	async run(_input, { key: taskId }) {
		if (!taskId) return;

		const task = await taskQuery().where('tasks.id', '=', taskId).where('tasks.dueAllDay', '=', false).executeTakeFirst();
		if (!task) return;
		if (task.due.getTime() > Date.now() + 60_000) return task.due;

		await remind(await recipients(task.listId, task.ownerId), task, task.due.toTemporalInstant(), 'UTC');
	},
});

/** The next time of day a user wants to hear about tasks due on that day, after now */
function nextDailyRun(preferences: TasksPreferences, timeZone: string): Date {
	const now = Temporal.Now.zonedDateTimeISO(timeZone);
	let next = now.toPlainDate().toZonedDateTime({ timeZone, plainTime: preferences.reminder_time });
	if (Temporal.ZonedDateTime.compare(next, now) <= 0) next = next.add({ days: 1 });
	return new Date(next.epochMilliseconds);
}

async function homeTimeZone(userId: string): Promise<string> {
	const user = await database.selectFrom('users').select('preferences').where('id', '=', userId).executeTakeFirst();
	return user?.preferences?.time_zone ?? 'UTC';
}

/** Reminds a user of the tasks due today on a day, at their reminder time */
const daily = jobs.define('tasks.daily', {
	concurrency: 4,
	async run(_input, { userId }) {
		if (!userId) return;

		const timeZone = await homeTimeZone(userId);
		const preferences = (await preferencesOf([userId])).get(userId)!;
		const today = Temporal.Now.plainDateISO(timeZone).toZonedDateTime('UTC');

		if (preferences.reminders) {
			const tasks = await taskQuery()
				.where('tasks.dueAllDay', '=', true)
				.where('tasks.due', '=', new Date(today.epochMilliseconds))
				.where(eb =>
					preferences.shared_reminders
						? eb.or([
								eb('task_lists.userId', '=', userId),
								eb(
									'task_lists.id',
									'in',
									sql<string>`(
									SELECT a."itemId" FROM acl.task_lists a JOIN users u ON u.id = ${userId}
									WHERE a.read AND (a."userId" = u.id OR a.role = ANY(u.roles) OR a.tag = ANY(u.tags))
								)`
								),
							])
						: eb('task_lists.userId', '=', userId)
				)
				.execute();

			for (const task of tasks) await remind([userId], task, reminderTime(task, preferences, timeZone)!, timeZone);
		}

		return nextDailyRun(preferences, timeZone);
	},
});

/** Keeps a daily reminder job for everyone who has task lists or has lists shared with them */
jobs.define('tasks.daily.schedule', {
	every: { hours: 1 },
	async run() {
		const { rows } = await sql<{ userId: string }>`
			SELECT "userId" FROM task_lists
			UNION SELECT "userId" FROM acl.task_lists WHERE "userId" IS NOT NULL
		`.execute(database);

		const existing = new Set((await daily.list()).map(job => job.userId));
		for (const { userId } of rows) {
			if (existing.has(userId)) continue;
			const preferences = (await preferencesOf([userId])).get(userId)!;
			await daily.enqueue({}, { key: userId, userId, at: nextDailyRun(preferences, await homeTimeZone(userId)) });
		}
	},
});

/** Schedules, moves, or cancels the reminder for a task after it changes */
export async function update(task: { id: string; due?: Date | null; dueAllDay?: boolean; completed?: boolean }): Promise<void> {
	if (!task.due || task.dueAllDay || task.completed || task.due.getTime() < Date.now() - 60_000) {
		await timed.cancel(task.id);
		return;
	}
	await timed.enqueue({}, { key: task.id, at: task.due, replace: true });
}

export async function cancel(taskId: string): Promise<void> {
	await timed.cancel(taskId);
}
