import type { SyncStore } from '@axium/client/sync';
import type { PushNotification } from '@axium/core/notifications';
import { Application, ApplicationSettings, Utils } from '@nativescript/core';
import type * as z from 'zod';
import { currentAccount, type AccountInfo } from './account';
import { connectInBackground } from './api';
import { launchIntent, requestNotificationPermission, showNotification } from './notifications';

/** A notification scheduled on this device, so it arrives even without a connection */
export interface Reminder {
	/** When to show it, in milliseconds since the epoch */
	time: number;
	notification: PushNotification;
}

/** Reminders by a key that stays the same for as long as they are for the same thing */
export type Reminders = Record<string, Reminder>;

export interface ReminderSource {
	/** Brings the account's objects up to date */
	pull(this: void, account: AccountInfo): Promise<SyncStore>;
	/** Which reminders the account has, including ones from the last few minutes. Without any information about that it is `null`. */
	find(this: void, account: AccountInfo, sync: SyncStore): Reminders | null;
}

/** What reminders depend on besides the synced objects */
export interface ReminderContext<Preferences> {
	userId: string;
	timeZone: string;
	preferences: Preferences;
}

const remindersKey = 'reminders.scheduled';
const permissionAskedKey = 'reminders.permission_asked';

/** Reminders missed while the device was off are still shown within this long */
const missedLimit = Temporal.Duration.from({ hours: 24 });

/** How long to wait for the server when checking a reminder is still wanted, in milliseconds */
const checkTimeout = 5000;

/** Android limits how many alarms an app has */
const maxAlarms = 200;

let source: ReminderSource | undefined;

/** Sets where reminders come from, which has to happen whenever the app starts. */
export function provideReminders(provided: ReminderSource): void {
	source = provided;
}

/** The context a user's reminders were last scheduled with, so they can be scheduled again offline and in the background */
export function savedReminderContext<Schema extends z.ZodType>(
	key: string,
	userId: string,
	schema: Schema
): ReminderContext<z.infer<Schema>> | null {
	const data = ApplicationSettings.getString(key);
	if (!data) return null;

	try {
		const saved = JSON.parse(data);
		if (saved.userId != userId) return null;
		return { userId, timeZone: saved.timeZone, preferences: schema.parse(saved.preferences) };
	} catch {
		return null;
	}
}

export function saveReminderContext(key: string, context: ReminderContext<unknown>): void {
	ApplicationSettings.setString(key, JSON.stringify(context));
}

function context(): android.content.Context {
	return Utils.android.getApplicationContext();
}

function loadReminders(): Reminders {
	return JSON.parse(ApplicationSettings.getString(remindersKey, '{}'));
}

function saveReminders(reminders: Reminders): void {
	ApplicationSettings.setString(remindersKey, JSON.stringify(reminders));
}

function alarmManager(): android.app.AlarmManager {
	return context().getSystemService(android.app.AlarmManager.class) as android.app.AlarmManager;
}

function alarm(key: string, flags: number): android.app.PendingIntent | null {
	const intent = new android.content.Intent()
		.setClassName(context(), 'app.axium.ReminderReceiver')
		.setData(android.net.Uri.fromParts('reminder', key, null!));
	return android.app.PendingIntent.getBroadcast(context(), 0, intent, android.app.PendingIntent.FLAG_IMMUTABLE | flags);
}

function setAlarm(key: string, time: number): void {
	const manager = alarmManager();
	const pending = alarm(key, android.app.PendingIntent.FLAG_UPDATE_CURRENT)!;

	if (android.os.Build.VERSION.SDK_INT < 31 || manager.canScheduleExactAlarms()) {
		manager.setExactAndAllowWhileIdle(android.app.AlarmManager.RTC_WAKEUP, time, pending);
	} else {
		manager.setAndAllowWhileIdle(android.app.AlarmManager.RTC_WAKEUP, time, pending);
	}
}

function cancelAlarm(key: string): void {
	const pending = alarm(key, android.app.PendingIntent.FLAG_NO_CREATE);
	if (!pending) return;
	alarmManager().cancel(pending);
	pending.cancel();
}

/**
 * Schedules alarms for the reminders that aren't due yet, replacing the previous ones.
 * @returns how many there are
 */
export function scheduleReminders(reminders: Reminders): number {
	const now = Date.now();
	const upcoming = Object.entries(reminders).filter(([, { time }]) => time > now);
	const wanted = Object.fromEntries(upcoming.sort(([, first], [, second]) => first.time - second.time).slice(0, maxAlarms));

	const scheduled = loadReminders();
	for (const key of Object.keys(scheduled)) if (!(key in wanted)) cancelAlarm(key);
	for (const [key, { time }] of Object.entries(wanted)) if (scheduled[key]?.time != time) setAlarm(key, time);

	saveReminders(wanted);
	return Object.keys(wanted).length;
}

let isAsking = false;

/** Asks for permission to show reminders the first time there are any. */
export async function askForNotifications(): Promise<void> {
	const activity = Application.android.foregroundActivity;
	if (!activity || isAsking || ApplicationSettings.getBoolean(permissionAskedKey, false)) return;

	isAsking = true;
	try {
		await requestNotificationPermission(activity);
		ApplicationSettings.setBoolean(permissionAskedKey, true);
	} finally {
		isAsking = false;
	}
}

function timeout(): Promise<never> {
	const { promise, reject } = Promise.withResolvers<never>();
	setTimeout(() => reject(new Error('Timed out')), checkTimeout);
	return promise;
}

/** The reminders after getting the latest changes from the server, or `null` when that isn't possible, such as offline */
async function latestReminders(): Promise<Reminders | null> {
	try {
		const account = await Promise.race([connectInBackground(), timeout()]);
		if (!account || !source) return null;
		return source.find(account, await Promise.race([source.pull(account), timeout()]));
	} catch {
		return null;
	}
}

async function remind(key: string): Promise<void> {
	const { [key]: reminder, ...others } = loadReminders();
	if (!reminder) return;
	saveReminders(others);

	const latest = await latestReminders();
	if (latest) scheduleReminders(latest);
	const current = latest ? latest[key] : reminder;
	if (!currentAccount() || current?.time != reminder.time) return;

	showNotification(current.notification, key, launchIntent(current.notification.url));
}

/** Sets the alarms again after a restart, which clears them */
function restoreAlarms(): void {
	const reminders = loadReminders();
	const oldest = Temporal.Now.instant().subtract(missedLimit).epochMilliseconds;

	for (const [key, { time }] of Object.entries(reminders)) {
		if (time < oldest) delete reminders[key];
		else setAlarm(key, time);
	}

	saveReminders(reminders);
}

@NativeClass()
@JavaProxy('app.axium.ReminderReceiver')
export class ReminderReceiver extends android.content.BroadcastReceiver {
	onReceive(_context: android.content.Context, intent: android.content.Intent): void {
		const key = intent.getData()?.getSchemeSpecificPart();
		if (!key) return;

		const pending = this.goAsync();
		remind(key)
			.catch(error => console.error('Could not show reminder:', error))
			.finally(() => pending.finish());
	}
}

@NativeClass()
@JavaProxy('app.axium.ReminderBootReceiver')
export class ReminderBootReceiver extends android.content.BroadcastReceiver {
	onReceive(): void {
		restoreAlarms();

		const pending = this.goAsync();
		latestReminders()
			.then(latest => latest && scheduleReminders(latest))
			.catch(error => console.error('Could not update reminders:', error))
			.finally(() => pending.finish());
	}
}
