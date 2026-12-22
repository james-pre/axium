import { zonedEvents, withInvitations } from '@axium/calendar/client/sync';
import { CalendarPreferences } from '@axium/calendar/common';
import { reminderNotification, remindersBetween, reminderTag } from '@axium/calendar/reminders';
import type { SyncStore } from '@axium/client/sync';
import { filterNotifications } from '@axium/mobile/notifications';
import {
	askForNotifications,
	provideReminders,
	savedReminderContext,
	saveReminderContext,
	scheduleReminders,
	type ReminderContext,
	type Reminders,
} from '@axium/mobile/reminders';
import { ApplicationSettings } from '@nativescript/core';
import { deviceSync } from './deviceSync.svelte';
import { pullCalendars } from './sync';

const contextKey = 'calendar.reminder_context';
const disabledKey = 'calendar.reminders_disabled';

/** How far ahead reminders are scheduled */
const ahead = Temporal.Duration.from({ hours: 7 * 24 });

/** How late a reminder's alarm can be */
const lateness = Temporal.Duration.from({ minutes: 15 });

let isDisabled = $state(ApplicationSettings.getBoolean(disabledKey, false));

/** Whether this app shows reminders, which others may do instead when they have the events too */
export function showsReminders(): boolean {
	return !deviceSync.enabled || !isDisabled;
}

export function setShowsReminders(shown: boolean): void {
	isDisabled = !shown;
	ApplicationSettings.setBoolean(disabledKey, isDisabled);
}

export function savedContext(userId: string): ReminderContext<CalendarPreferences> | null {
	return savedReminderContext(contextKey, userId, CalendarPreferences);
}

function calendarReminders(sync: SyncStore, { userId, timeZone, preferences }: ReminderContext<CalendarPreferences>): Reminders {
	const reminders: Reminders = {};
	deviceSync.refresh();
	if (!showsReminders()) return reminders;

	const now = Temporal.Now.instant();
	const stored = sync.get('events');
	const events = zonedEvents(stored, withInvitations(sync.get('calendars'), stored), timeZone);

	for (const reminder of remindersBetween(events, userId, preferences, now.subtract(lateness), now.add(ahead))) {
		const time = reminder.time.epochMilliseconds;
		reminders[`${reminder.event.id}:${time}`] = { time, notification: reminderNotification(reminder) };
	}

	return reminders;
}

/** Schedules reminders for the coming days, remembering what they depend on. */
export function updateReminders(sync: SyncStore, context: ReminderContext<CalendarPreferences>): void {
	saveReminderContext(contextKey, context);
	if (scheduleReminders(calendarReminders(sync, context))) void askForNotifications();
}

/** Schedules reminders again after changes made while the app isn't open. */
export function refreshReminders(sync: SyncStore, userId: string): void {
	const context = savedContext(userId);
	if (context) scheduleReminders(calendarReminders(sync, context));
}

filterNotifications(notification => {
	deviceSync.refresh();
	return showsReminders() || !notification.tag?.startsWith(reminderTag);
});

provideReminders({
	pull: pullCalendars,
	find({ userId }, sync) {
		const context = savedContext(userId);
		return context && calendarReminders(sync, context);
	},
});
