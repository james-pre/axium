import type { SyncStore } from '@axium/client/sync';
import type { AccountInfo } from '@axium/mobile/account';
import {
	askForNotifications,
	provideReminders,
	savedReminderContext,
	saveReminderContext,
	scheduleReminders,
	type ReminderContext,
	type Reminders,
} from '@axium/mobile/reminders';
import { reminderNotification, reminderTime, TasksPreferences, type TaskList } from '@axium/tasks/common';
import { taskSync } from './sync';

const contextKey = 'tasks.reminder_context';

export function savedPreferences(userId: string): TasksPreferences | null {
	return savedReminderContext(contextKey, userId, TasksPreferences)?.preferences ?? null;
}

/** The reminders the user would get from the server, by task ID */
function taskReminders(lists: TaskList[], { userId, timeZone, preferences }: ReminderContext<TasksPreferences>): Reminders {
	const reminders: Reminders = {};

	for (const list of preferences.reminders ? lists : []) {
		if (list.userId != userId && !preferences.shared_reminders) continue;

		for (const task of list.tasks ?? []) {
			const { due } = task;
			const time = reminderTime(task, preferences, timeZone);
			if (task.completed || !due || !time) continue;
			const notification = reminderNotification({ ...task, due }, list.name, time, timeZone);
			reminders[task.id] = { time: time.epochMilliseconds, notification };
		}
	}

	return reminders;
}

export function updateReminders(lists: TaskList[], context: ReminderContext<TasksPreferences>): void {
	saveReminderContext(contextKey, context);
	if (scheduleReminders(taskReminders(lists, context))) void askForNotifications();
}

provideReminders({
	async pull(account: AccountInfo): Promise<SyncStore> {
		const sync = taskSync(account);
		await sync.pull();
		return sync;
	},
	find({ userId }, sync) {
		const context = savedReminderContext(contextKey, userId, TasksPreferences);
		return context && taskReminders(sync.get('task_lists'), context);
	},
});
