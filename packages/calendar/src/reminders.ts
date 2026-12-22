import type { PushNotification } from '@axium/core/notifications';
import { text } from '@james-pre/locales';
import { occurrencesOf } from './client/occurrences.js';
import { totalMinutes, type CalendarPreferences, type Reminders, type ZonedEvent } from './common.js';

/** In minutes */
const day = 24 * 60;

/** How long before midnight at the start of an all-day event a time is, on the day itself or a number of days before */
export function beforeDay(days: number, { hour, minute }: Temporal.PlainTime): Temporal.Duration {
	return Temporal.Duration.from({ minutes: Math.round(days * day) - hour * 60 - minute }).round({ largestUnit: 'hours' });
}

/** The time of day a reminder for an all-day event is at, and how many days before it, like {@link beforeDay} */
export function dayAndTime(reminder: Temporal.Duration): { days: number; time: Temporal.PlainTime } {
	const minutes = totalMinutes(reminder);
	const days = Math.ceil(minutes / day);
	return { days, time: new Temporal.PlainTime().add({ minutes: days * day - minutes }) };
}

/** When a user is reminded of events without reminders of their own */
export function defaultReminders(isAllDay: boolean, preferences: CalendarPreferences): Reminders {
	if (!isAllDay) return preferences.reminders;
	return preferences.all_day_reminders.map(reminder => beforeDay(totalMinutes(reminder) / day, preferences.all_day_reminder_time));
}

/** When a user is reminded of an event */
export function remindersOf(
	event: Pick<ZonedEvent, 'attendees' | 'calendar' | 'isAllDay' | 'reminders'>,
	userId: string,
	preferences: CalendarPreferences
): Reminders {
	const invitation = event.attendees.find(attendee => attendee.userId == userId);
	if (invitation?.status == 'declined') return [];
	if (event.reminders) return event.reminders;
	return invitation || event.calendar?.userId == userId ? defaultReminders(event.isAllDay, preferences) : [];
}

export interface DueReminder {
	/** The event with the times of the occurrence the reminder is for */
	event: ZonedEvent;
	time: Temporal.Instant;
}

/** The time of day is kept when clocks change before an all-day event */
function reminderTime({ start, isAllDay }: ZonedEvent, reminder: Temporal.Duration): Temporal.Instant {
	const time = isAllDay ? start.toPlainDateTime().subtract(reminder).toZonedDateTime(start.timeZoneId) : start.subtract(reminder);
	return time.toInstant();
}

/** A user's reminders from `from` up to and including `to`, soonest first */
export function remindersBetween(
	events: ZonedEvent[],
	userId: string,
	preferences: CalendarPreferences,
	from: Temporal.Instant,
	to: Temporal.Instant
): DueReminder[] {
	const reminders: DueReminder[] = [];

	for (const source of events) {
		const wanted = remindersOf(source, userId, preferences);
		if (!wanted.length) continue;

		const minutes = wanted.map(totalMinutes);
		const { timeZoneId } = source.start;
		// clocks can change between a reminder and its event
		const start = from.toZonedDateTimeISO(timeZoneId).add({ minutes: Math.min(...minutes) - 120 });
		const end = to.toZonedDateTimeISO(timeZoneId).add({ minutes: Math.max(...minutes) + 120 });

		for (const { event } of occurrencesOf(source, start, end)) {
			for (const time of new Set(wanted.map(reminder => reminderTime(event, reminder).epochMilliseconds))) {
				if (time < from.epochMilliseconds || time > to.epochMilliseconds) continue;
				reminders.push({ event, time: Temporal.Instant.fromEpochMilliseconds(time) });
			}
		}
	}

	return reminders.sort((first, second) => Temporal.Instant.compare(first.time, second.time));
}

export const reminderUnits = ['minutes', 'hours', 'days', 'weeks'] as const;

export type ReminderUnit = (typeof reminderUnits)[number];

/** Uses the largest unit that some minutes can be written with as a whole number */
export function wholeDuration(minutes: number): Temporal.Duration {
	const lengths = { weeks: 7 * day, days: day, hours: 60 };
	for (const [unit, length] of Object.entries(lengths))
		if (minutes && minutes % length == 0) return Temporal.Duration.from({ [unit]: minutes / length });
	return Temporal.Duration.from({ minutes });
}

function durationText(duration: Temporal.Duration): string {
	return reminderUnits
		.toReversed()
		.filter(unit => duration[unit])
		.map(unit => text(`calendar.duration.${unit}.${duration[unit] == 1 ? 'one' : 'other'}`, { count: duration[unit] }))
		.join(' ');
}

/** Describes when a reminder is, such as "15 minutes before" or "On the day at 9:00 AM" */
export function reminderText(reminder: Temporal.Duration, isAllDay: boolean): string {
	if (!isAllDay) {
		if (reminder.blank) return text('calendar.reminders.at_start');
		return text(reminder.sign > 0 ? 'calendar.reminders.before' : 'calendar.reminders.after', {
			duration: durationText(reminder.abs()),
		});
	}

	const { days, time } = dayAndTime(reminder);
	const at = time.toLocaleString(undefined, { hour: 'numeric', minute: '2-digit' });
	if (!days) return text('calendar.reminders.same_day', { time: at });
	if (days == 1) return text('calendar.reminders.day_before', { time: at });
	return text('calendar.reminders.days_before', { count: days, time: at });
}

/** How long after `time` an event starts, such as "In 15 minutes" or "Tomorrow" */
function untilText({ start, isAllDay }: ZonedEvent, time: Temporal.Instant): string {
	if (isAllDay) {
		const { days } = time.toZonedDateTimeISO(start.timeZoneId).toPlainDate().until(start.toPlainDate(), { largestUnit: 'days' });
		if (days <= 0) return text('calendar.reminders.today');
		return days == 1
			? text('calendar.reminders.tomorrow')
			: text('calendar.reminders.in', { duration: durationText(Temporal.Duration.from({ days })) });
	}
	const minutes = Math.round((start.epochMilliseconds - time.epochMilliseconds) / 60_000);
	return minutes <= 0
		? text('calendar.reminders.now')
		: text('calendar.reminders.in', { duration: durationText(wholeDuration(minutes)) });
}

/** The page for an event, showing the time it happens at `start` */
export function eventURL({ id, start }: Pick<ZonedEvent, 'id' | 'start'>): string {
	return `/calendar?event=${id}&at=${start.epochMilliseconds}`;
}

/** What the tags of reminders start with */
export const reminderTag = 'calendar.reminder:';

export function reminderNotification({ event, time }: DueReminder): PushNotification {
	return {
		title: event.summary || text('calendar.mobile.untitled'),
		body: [untilText(event, time), event.location].filter(Boolean).join('\n'),
		url: eventURL(event),
		tag: reminderTag + event.id,
		timestamp: time.epochMilliseconds,
	};
}
