import type { EventInitProp } from '@axium/calendar/client';
import { editableEvent } from '@axium/calendar/client/sync';
import { movedExcludes } from '@axium/calendar/client/recurrence';
import {
	toDate,
	toDateTime,
	totalMinutes,
	type Attendee,
	type AttendeeInit,
	type AttendeeStatus,
	type CalendarPreferences,
	type ZonedEvent,
} from '@axium/calendar/common';
import { remindersOf, wholeDuration } from '@axium/calendar/reminders';
import { builtinColors, colorHashHex, encodeColor } from '@axium/core/color';

/** What Android stores about an event that other apps can change */
export interface DeviceEvent {
	/** The ID of the calendar on the server */
	calendarId: string;
	summary: string;
	description: string | null;
	location: string | null;
	/** In epoch milliseconds, which are midnight UTC for all-day events */
	start: number;
	/** In milliseconds */
	length: number;
	isAllDay: boolean;
	timeZone: string;
	recurrence: string | null;
	excludes: string[];
	/** As an ARGB integer */
	color: number | null;
	/** People besides the user and the organizer */
	attendees: DevicePerson[];
	/** Who the event is from, when that isn't the user */
	organizer: DevicePerson | null;
	/** The user's own status, when they are among the attendees */
	answer: AttendeeStatus | null;
	/** In minutes before the start. Android has none for later times. */
	reminders: number[];
}

export interface DevicePerson {
	email: string;
	name: string | null;
	status: AttendeeStatus;
}

const day = 24 * 60 * 60 * 1000;

function instant(milliseconds: number): Temporal.Instant {
	return Temporal.Instant.fromEpochMilliseconds(milliseconds);
}

/* Colors */

export function colorNumber(encoded: string): number {
	return 0xff000000 | parseInt(encoded.slice(2), 16) | 0;
}

export function calendarColorNumber({ color, name }: { color?: string | null; name: string }): number {
	return colorNumber(color || encodeColor(colorHashHex(name || 'calendar')));
}

/* Recurrence */

const untilPattern = /UNTIL=(\d{8})(?:T(\d{6})Z?)?/;

/** Converts the end of a recurrence rule from the time zone's own time, which Axium uses, to UTC. */
function toDeviceRule(recurrence: string, timeZone: string, isAllDay: boolean): string {
	return recurrence.replace(untilPattern, (_, date: string, time?: string) => {
		if (isAllDay) return 'UNTIL=' + date;
		const local = Temporal.PlainDateTime.from(`${date}T${time ?? '235959'}`);
		return 'UNTIL=' + toDateTime(local.toZonedDateTime(timeZone).toInstant());
	});
}

function fromDeviceRule(recurrence: string, timeZone: string, isAllDay: boolean): string {
	return recurrence.replace(untilPattern, (_, date: string, time?: string) => {
		if (isAllDay || !time) return `UNTIL=${date}T235959Z`;
		const local = Temporal.Instant.from(`${date}T${time}Z`).toZonedDateTimeISO(timeZone);
		const [localDate, localTime] = local.toPlainDateTime().toString({ smallestUnit: 'second' }).replaceAll(/[-:]/g, '').split('T');
		return `UNTIL=${localDate}T${localTime}Z`;
	});
}

/** Reads Android's list of times a recurring event doesn't happen. */
export function parseExcludes(written: string | null, isAllDay: boolean, timeZone: string): string[] {
	return (written ?? '')
		.split(/[\n,]/)
		.filter(Boolean)
		.map(entry => {
			const [zone, time] = entry.includes(';') ? entry.split(';') : [null, entry];
			if (isAllDay) return time.slice(0, 8);
			if (time.endsWith('Z')) return time;
			return toDateTime(
				Temporal.PlainDateTime.from(time)
					.toZonedDateTime(zone?.replace('TZID=', '') ?? timeZone)
					.toInstant()
			);
		});
}

const durationPattern = /^P(?:(\d+)W)?(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/;

/** Reads a duration such as `PT1H`, or `P3600S` as calendar apps on Android write it, in milliseconds. */
export function parseDuration(written: string | null): number {
	const [, weeks = 0, days = 0, hours = 0, minutes = 0, seconds = 0] = durationPattern.exec(written ?? '') ?? [];
	return ((((+weeks * 7 + +days) * 24 + +hours) * 60 + +minutes) * 60 + +seconds) * 1000;
}

/* Events */

/** Midnight UTC of a day, which is how Android represents days */
function utcDay(date: Temporal.ZonedDateTime): number {
	return date.toPlainDate().toZonedDateTime('UTC').epochMilliseconds;
}

/** The reminders that aren't after an event starts, the way Android stores them */
export function deviceReminders(reminders: Temporal.Duration[]): number[] {
	const minutes = reminders.map(totalMinutes).filter(minutes => minutes >= 0);
	return [...new Set(minutes)].sort((first, second) => first - second);
}

/** Describes an event the way Android stores it for a user. */
export function deviceEvent(event: ZonedEvent, userId: string, preferences: CalendarPreferences): DeviceEvent {
	const { isAllDay } = event;
	const others = event.attendees.filter(attendee => attendee.userId != userId);
	const organizer = others.find(attendee => attendee.isOrganizer);
	const person = ({ email, name, status }: Attendee): DevicePerson => ({ email, name: name || null, status });
	const { timeZoneId } = event.start;
	const start = isAllDay ? utcDay(event.start) : event.start.epochMilliseconds;
	const end = isAllDay ? utcDay(event.end) : event.end.epochMilliseconds;

	return {
		calendarId: event.calendar?.id ?? event.calId,
		summary: event.summary,
		description: event.description || null,
		location: event.location || null,
		start,
		length: Math.max(end - start, isAllDay ? day : 0),
		isAllDay,
		timeZone: isAllDay ? 'UTC' : timeZoneId,
		recurrence: event.recurrence ? toDeviceRule(event.recurrence, timeZoneId, isAllDay) : null,
		excludes: event.recurrence ? (event.recurrenceExcludes ?? []) : [],
		color: event.color ? colorNumber(event.color) : null,
		attendees: others
			.filter(attendee => attendee != organizer)
			.map(person)
			.sort((first, second) => first.email.localeCompare(second.email)),
		organizer: organizer ? person(organizer) : null,
		answer: event.attendees.find(attendee => attendee.userId == userId)?.status ?? null,
		reminders: deviceReminders(remindersOf(event, userId, preferences)),
	};
}

/** The columns of Android's events table for an event */
export function eventColumns(event: DeviceEvent): Record<string, string | null> {
	const colorIndex = event.color === null ? -1 : builtinColors.findIndex(color => colorNumber('00' + color.slice(1)) == event.color);

	return {
		title: event.summary,
		description: event.description,
		eventLocation: event.location,
		dtstart: String(event.start),
		// Android wants a duration for recurring events and an end for the others
		dtend: event.recurrence ? null : String(event.start + event.length),
		duration: event.recurrence ? (event.isAllDay ? `P${Math.round(event.length / day)}D` : `P${event.length / 1000}S`) : null,
		rrule: event.recurrence,
		exdate: event.excludes.join(',') || null,
		allDay: event.isAllDay ? '1' : '0',
		eventTimezone: event.timeZone,
		eventColor: event.color === null ? null : String(event.color),
		hasAlarm: event.reminders.length ? '1' : '0',
		eventColor_index: colorIndex == -1 ? null : String(colorIndex + 1),
	};
}

type Times = Pick<EventInitProp, 'start' | 'end' | 'isAllDay'>;

function timesOf({ start, length, isAllDay }: DeviceEvent, timeZone: string): Times {
	const at = (time: number) =>
		isAllDay
			? instant(time).toZonedDateTimeISO('UTC').toPlainDate().toZonedDateTime(timeZone)
			: instant(time).toZonedDateTimeISO(timeZone);
	return { start: at(start), end: at(start + length), isAllDay };
}

function attendeesOf({ attendees }: DeviceEvent): AttendeeInit[] {
	return attendees.map(({ email, name }) => ({ email, name }));
}

/** Reads a new event from the way Android stores it. */
export function initFromDevice(event: DeviceEvent, timeZone: string): EventInitProp {
	const color = event.color === null ? null : (event.color & 0xffffff).toString(16).padStart(6, '0');

	return {
		calId: event.calendarId,
		summary: event.summary,
		description: event.description,
		location: event.location,
		...timesOf(event, timeZone),
		color: color && encodeColor(color, builtinColors.includes('#' + color)),
		recurrence: event.recurrence ? fromDeviceRule(event.recurrence, timeZone, event.isAllDay) : null,
		recurrenceExcludes: event.excludes,
		attendees: attendeesOf(event),
		reminders: event.reminders.map(wholeDuration),
	};
}

/**
 * Applies what was changed on the device to an event, leaving alone what wasn't.
 * @param before The event as it was last written to the device
 * @param after The event as it is on the device now
 * @returns `null` when nothing was changed
 */
export function mergeEvent(current: ZonedEvent, before: DeviceEvent, after: DeviceEvent): EventInitProp | null {
	const changed = initFromDevice(after, current.start.timeZoneId);
	const changes: Partial<EventInitProp> = {};

	if (before.calendarId != after.calendarId) changes.calId = changed.calId;
	for (const key of ['summary', 'description', 'location', 'color'] as const)
		if (before[key] !== after[key]) Object.assign(changes, { [key]: changed[key] });

	if (before.start != after.start || before.length != after.length || before.isAllDay != after.isAllDay) {
		const { start, end, isAllDay } = changed;
		Object.assign(changes, { start, end, isAllDay, recurrenceExcludes: movedExcludes(current, changed) });
	}

	if (before.recurrence !== after.recurrence || before.excludes.toSorted().join() != after.excludes.toSorted().join()) {
		const { recurrence, recurrenceExcludes } = changed;
		Object.assign(changes, { recurrence, recurrenceExcludes });
	}

	const emails = new Set(after.attendees.map(({ email }) => email));
	const known = new Set(before.attendees.map(({ email }) => email));
	if (emails.size != known.size || emails.difference(known).size) {
		const kept = current.attendees.filter(({ email }) => emails.has(email) || !known.has(email));
		const added = attendeesOf(after).filter(({ email }) => !known.has(email) && !kept.some(attendee => attendee.email == email));
		changes.attendees = [...kept, ...added];
	}

	return Object.keys(changes).length ? { ...editableEvent(current), ...changes } : null;
}

/** Identifies one time a recurring event happens from when Android says it would have started. */
export function originalKey(time: number, isAllDay: boolean): string {
	return isAllDay ? toDate(instant(time).toZonedDateTimeISO('UTC')) : toDateTime(instant(time));
}
