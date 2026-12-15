import { setPrefix, setToken } from '@axium/client/requests';
import { accountInfo, backgroundToken, currentAccount, type AccountInfo } from '@axium/mobile/account';
import { launchIntent, requestNotificationPermission, showNotification } from '@axium/mobile/notifications';
import { reminderNotification, reminderTag, reminderTime, TasksPreferences, type ReminderTask, type TaskList } from '@axium/tasks/common';
import { ApplicationSettings, Utils } from '@nativescript/core';
import { taskSync } from './sync';

/** A reminder scheduled on this device, so it arrives even without a connection */
interface Reminder {
	task: Omit<ReminderTask, 'due'> & {
		/** In milliseconds since the epoch */
		due: number;
	};
	listName: string;
	/** When to remind, in milliseconds since the epoch */
	time: number;
	timeZone: string;
}

/** What reminders depend on besides the tasks */
export interface ReminderContext {
	userId: string;
	timeZone: string;
	preferences: TasksPreferences;
}

const remindersKey = 'tasks.reminders';
const contextKey = 'tasks.reminder_context';
const permissionAskedKey = 'tasks.notifications_asked';

/** Reminders missed while the device was off are still shown within this long */
const missedLimit = Temporal.Duration.from({ hours: 24 });

/** How long to wait for the server when checking a reminder is still wanted, in milliseconds */
const checkTimeout = 5000;

function context(): android.content.Context {
	return Utils.android.getApplicationContext();
}

/** The context a user's reminders were last scheduled with, so they can be scheduled again offline and in the background */
export function savedReminderContext(userId: string): ReminderContext | null {
	const data = ApplicationSettings.getString(contextKey);
	if (!data) return null;

	try {
		const saved = JSON.parse(data);
		if (saved.userId != userId) return null;
		return { userId, timeZone: saved.timeZone, preferences: TasksPreferences.parse(saved.preferences) };
	} catch {
		return null;
	}
}

function loadReminders(): Record<string, Reminder> {
	return JSON.parse(ApplicationSettings.getString(remindersKey, '{}'));
}

function saveReminders(reminders: Record<string, Reminder>): void {
	ApplicationSettings.setString(remindersKey, JSON.stringify(reminders));
}

function alarmManager(): android.app.AlarmManager {
	return context().getSystemService(android.app.AlarmManager.class) as android.app.AlarmManager;
}

function alarm(taskId: string, flags: number): android.app.PendingIntent | null {
	const intent = new android.content.Intent()
		.setClassName(context(), 'app.axium.tasks.ReminderReceiver')
		.setData(android.net.Uri.fromParts('reminder', taskId, null!));
	return android.app.PendingIntent.getBroadcast(context(), 0, intent, android.app.PendingIntent.FLAG_IMMUTABLE | flags);
}

function setAlarm(taskId: string, reminder: Reminder): void {
	const manager = alarmManager();
	const pending = alarm(taskId, android.app.PendingIntent.FLAG_UPDATE_CURRENT)!;

	if (android.os.Build.VERSION.SDK_INT < 31 || manager.canScheduleExactAlarms()) {
		manager.setExactAndAllowWhileIdle(android.app.AlarmManager.RTC_WAKEUP, reminder.time, pending);
	} else {
		manager.setAndAllowWhileIdle(android.app.AlarmManager.RTC_WAKEUP, reminder.time, pending);
	}
}

function cancelAlarm(taskId: string): void {
	const pending = alarm(taskId, android.app.PendingIntent.FLAG_NO_CREATE);
	if (!pending) return;
	alarmManager().cancel(pending);
	pending.cancel();
}

/** Schedules device alarms for the reminders the user would get from the server, replacing the previous ones. */
export function scheduleReminders(lists: TaskList[], context: ReminderContext): number {
	const { userId, timeZone, preferences } = context;
	ApplicationSettings.setString(contextKey, JSON.stringify(context));

	const wanted: Record<string, Reminder> = {};
	const now = Date.now();

	for (const list of preferences.reminders ? lists : []) {
		if (list.userId != userId && !preferences.shared_reminders) continue;

		for (const task of list.tasks ?? []) {
			if (task.completed || !task.due) continue;

			const time = reminderTime(task, preferences, timeZone);
			if (!time || time.epochMilliseconds <= now) continue;

			wanted[task.id] = {
				task: { id: task.id, listId: task.listId, summary: task.summary, due: task.due.getTime(), dueAllDay: task.dueAllDay },
				listName: list.name,
				time: time.epochMilliseconds,
				timeZone,
			};
		}
	}

	const scheduled = loadReminders();
	for (const taskId of Object.keys(scheduled)) if (!(taskId in wanted)) cancelAlarm(taskId);
	for (const [taskId, reminder] of Object.entries(wanted)) if (scheduled[taskId]?.time != reminder.time) setAlarm(taskId, reminder);

	saveReminders(wanted);
	return Object.keys(wanted).length;
}

/** Asks for permission to show reminders the first time there are any. */
export async function askForNotifications(activity: android.app.Activity): Promise<void> {
	if (ApplicationSettings.getBoolean(permissionAskedKey, false)) return;
	ApplicationSettings.setBoolean(permissionAskedKey, true);
	await requestNotificationPermission(activity);
}

function timeout(): Promise<never> {
	const { promise, reject } = Promise.withResolvers<never>();
	setTimeout(() => reject(new Error('Timed out')), checkTimeout);
	return promise;
}

/** Pulls the latest task lists from the server, returning `null` when they could not be pulled, such as offline. */
async function pullLists(account: android.accounts.Account, info: AccountInfo): Promise<TaskList[] | null> {
	try {
		const token = await Promise.race([backgroundToken(account), timeout()]);
		if (!token) return null;

		setPrefix(new URL('/api/', info.server).href);
		setToken(token);

		const sync = taskSync(info);
		await Promise.race([sync.pull(), timeout()]);
		return sync.get('task_lists');
	} catch {
		return null;
	}
}

/** Whether a task is still as it was when its reminder was scheduled */
function isCurrent(reminder: Reminder, lists: TaskList[]): boolean {
	const list = lists.find(list => list.id == reminder.task.listId);
	const task = list?.tasks?.find(task => task.id == reminder.task.id);
	return !!task && !task.completed && task.due?.getTime() == reminder.task.due && task.dueAllDay == reminder.task.dueAllDay;
}

async function remind(taskId: string): Promise<void> {
	const reminders = loadReminders();
	const reminder = reminders[taskId];
	if (!reminder) return;

	delete reminders[taskId];
	saveReminders(reminders);

	const account = currentAccount();
	if (!account) return;

	const info = accountInfo(account);
	const lists = await pullLists(account, info);
	const context = savedReminderContext(info.userId);
	if (lists && context) scheduleReminders(lists, context);
	if (lists && !isCurrent(reminder, lists)) return;

	const task = { ...reminder.task, due: new Date(reminder.task.due) };
	const notification = reminderNotification(
		task,
		reminder.listName,
		Temporal.Instant.fromEpochMilliseconds(reminder.time),
		reminder.timeZone
	);
	showNotification(notification, reminderTag(taskId), launchIntent(notification.url));
}

/** Sets the alarms again after a restart, which clears them */
function restoreAlarms(): void {
	const reminders = loadReminders();
	const oldest = Temporal.Now.instant().subtract(missedLimit).epochMilliseconds;

	for (const [taskId, reminder] of Object.entries(reminders)) {
		if (reminder.time < oldest) delete reminders[taskId];
		else setAlarm(taskId, reminder);
	}

	saveReminders(reminders);
}

@NativeClass()
@JavaProxy('app.axium.tasks.ReminderReceiver')
export class ReminderReceiver extends android.content.BroadcastReceiver {
	onReceive(_context: android.content.Context, intent: android.content.Intent): void {
		const taskId = intent.getData()?.getSchemeSpecificPart();
		if (!taskId) return;

		const pending = this.goAsync();
		remind(taskId)
			.catch(error => console.error('Could not show reminder:', error))
			.finally(() => pending.finish());
	}
}

@NativeClass()
@JavaProxy('app.axium.tasks.BootReceiver')
export class BootReceiver extends android.content.BroadcastReceiver {
	onReceive(): void {
		restoreAlarms();
	}
}
