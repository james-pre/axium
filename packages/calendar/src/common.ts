import { $API, AccessControl, appPreferences, pickPermissions, type UserInternal } from '@axium/core';
import type {} from '@axium/core/apps';
import * as locales from '@james-pre/locales';
import type { WithRequired } from 'utilium';
import * as zt from '@james-pre/zod-temporal';
import * as z from 'zod';
import $pkg from '../package.json' with { type: 'json' };
import { Color } from '@axium/core/color';

export function withOrdinalSuffix(val: number): string {
	const tens = val % 10,
		hundreds = val % 100;

	if (tens == 1 && hundreds != 11) return val + 'st';
	if (tens == 2 && hundreds != 12) return val + 'nd';
	if (tens == 3 && hundreds != 13) return val + 'rd';
	return val + 'th';
}

/** The date and time `rrule` works with, which keeps wall-clock time in UTC fields */
export function toRRuleDate(date: Temporal.ZonedDateTime): Date {
	return new Date(Date.UTC(date.year, date.month - 1, date.day, date.hour, date.minute));
}

export function fromRRuleDate(date: Date, timeZone: string): Temporal.ZonedDateTime {
	return Temporal.PlainDateTime.from({
		year: date.getUTCFullYear(),
		month: date.getUTCMonth() + 1,
		day: date.getUTCDate(),
		hour: date.getUTCHours(),
		minute: date.getUTCMinutes(),
	}).toZonedDateTime(timeZone);
}

/** The first day of the week in the runtime's locale, from 1 (Monday) to 7 (Sunday) */
export function firstDayOfWeek(): number {
	const locale = new Intl.Locale(new Intl.DateTimeFormat().resolvedOptions().locale) as Intl.Locale & { weekInfo?: Intl.WeekInfo };
	const info = typeof locale.getWeekInfo == 'function' ? locale.getWeekInfo() : locale.weekInfo;
	return info?.firstDay ?? 7;
}

export function startOfWeek(date: Temporal.PlainDate, firstDay: number): Temporal.PlainDate {
	return date.subtract({ days: (date.dayOfWeek - firstDay + 7) % 7 });
}

export function weekDaysFor(date: Temporal.PlainDate, firstDay: number): Temporal.PlainDate[] {
	const start = startOfWeek(date, firstDay);
	return Array.from({ length: 7 }, (_, i) => start.add({ days: i }));
}

/** The ISO week number of the week starting on `weekStart`, which is the week of its Thursday */
export function weekNumber(weekStart: Temporal.PlainDate): number {
	const thursday = weekStart.add({ days: (4 - weekStart.dayOfWeek + 7) % 7 });
	return thursday.weekOfYear ?? 0;
}

export function longWeekDay(date: Temporal.PlainDate | Temporal.ZonedDateTime): string {
	return date.toLocaleString(undefined, { weekday: 'long' });
}

export function weekDayOfMonth(date: Temporal.PlainDate | Temporal.ZonedDateTime): string {
	const weekOfMonth = Math.ceil(date.day / 7);
	return `${withOrdinalSuffix(weekOfMonth)} ${longWeekDay(date)}`;
}

/**
 * @todo this feels like a mess:
 * - Want to support "external" attendees where no associated user exists (no userId), email makes sense for the "key"
 * - For users, we want to use the userId as the "key"
 * - Need to check for uniqueness server-side
 */
export const attendeeStatuses = ['needs-action', 'accepted', 'declined', 'tentative'] as const;
export const AttendeeStatus = z.literal(attendeeStatuses);
export type AttendeeStatus = z.infer<typeof AttendeeStatus>;

export const AttendeeInit = z.object({
	email: z.email(),
	userId: z.uuid().nullish(),
	name: z.string().nullish(),
	/** Ignored for other users, who answer for themselves */
	status: AttendeeStatus.optional(),
	/** Whether the event is from this person. Events have at most one organizer. */
	isOrganizer: z.boolean().optional(),
});
export interface AttendeeInit extends z.infer<typeof AttendeeInit> {}

export const Attendee = AttendeeInit.extend({
	eventId: z.uuid(),
	status: AttendeeStatus,
	role: z.string().nullish(),
});
export interface Attendee extends z.infer<typeof Attendee> {}

export const EventFilter = z.object({
	start: zt.instant(),
	end: zt.instant(),
});
export interface EventFilter extends z.infer<typeof EventFilter> {}

/** The days from `start` up to but not including `end`, as instants in `timeZone` */
export function dateRangeFilter(start: Temporal.PlainDate, end: Temporal.PlainDate, timeZone: string): EventFilter {
	return {
		start: start.toZonedDateTime(timeZone).toInstant(),
		end: end.toZonedDateTime(timeZone).toInstant(),
	};
}

export function getSpanFilter(span: 'week' | 'month', at: Temporal.ZonedDateTime, firstDay: number): EventFilter {
	const date = at.toPlainDate();
	switch (span) {
		case 'week': {
			const start = startOfWeek(date, firstDay);
			return dateRangeFilter(start, start.add({ weeks: 1 }), at.timeZoneId);
		}
		case 'month': {
			const start = date.with({ day: 1 });
			return dateRangeFilter(start, start.add({ months: 1 }), at.timeZoneId);
		}
	}
}

/** Weeks and days only have a length relative to a date */
const reference = Temporal.PlainDate.from('2024-01-01');

export function totalMinutes(duration: Temporal.Duration): number {
	return duration.total({ unit: 'minutes', relativeTo: reference });
}

const reminder = zt.duration({ relativeTo: reference }).max({ weeks: 4 });

/** Reminders that aren't after an event starts */
export const EarlyReminders = reminder.min({ minutes: 0 }).array().max(5);

/**
 * How long before an event starts to remind someone of it.
 * All-day events start at midnight, so times on the day itself are negative.
 */
export const Reminders = reminder.min({ hours: -24 }).array().max(5);
export type Reminders = z.infer<typeof Reminders>;

export const EventData = z.object({
	calId: z.uuid(),
	summary: z.string().max(250),
	location: z.string().max(250).nullish(),
	start: z.coerce.date(),
	end: z.coerce.date(),
	isAllDay: z.coerce.boolean(),
	description: z.string().max(10_000).nullish(),
	color: Color.nullish(),
	recurrence: z.string().max(1000).nullish(),
	/** When occurrences that don't happen would start, from {@link occurrenceKey} */
	recurrenceExcludes: z.string().max(100).array().max(100).nullish(),
	/** The recurring event this one replaces an occurrence of */
	recurrenceId: z.uuid().nullish(),
	/** Only for the current user, or `null` to use their preferences */
	reminders: Reminders.nullish(),
});
export interface EventData extends z.infer<typeof EventData> {}

export const EventInit = EventData.extend({
	attendees: AttendeeInit.array().max(100),
	sendEmails: z.boolean(),
	/** Whether to update all recurring events (true) or just subsequent ones (false). Only valid when changing a recurring event. */
	recurrenceUpdateAll: z.boolean().optional(),
});
export interface EventInit extends z.infer<typeof EventInit> {}

export const Event = EventData.extend({
	id: z.uuid(),
	created: z.coerce.date(),
	attendees: Attendee.array(),
});
export interface Event extends z.infer<typeof Event> {
	calendar?: Calendar;
}

/** An event with its times in a time zone */
export interface ZonedEvent extends Omit<Event, 'start' | 'end'> {
	start: Temporal.ZonedDateTime;
	end: Temporal.ZonedDateTime;
}

/** Midnight in `timeZone` on the day an all-day event starts or ends, which may be stored as midnight in another time zone */
function nearestMidnight(time: Temporal.ZonedDateTime): Temporal.ZonedDateTime {
	return time.add({ hours: 12 }).startOfDay();
}

export function toZonedEvent(event: Event, timeZone: string): ZonedEvent {
	const start = event.start.toTemporalInstant().toZonedDateTimeISO(timeZone);
	const end = event.end.toTemporalInstant().toZonedDateTimeISO(timeZone);
	return event.isAllDay ? { ...event, start: nearestMidnight(start), end: nearestMidnight(end) } : { ...event, start, end };
}

/** Identifies an occurrence of a recurring event by its start, as an iCalendar date for all-day events and a date and time otherwise */
export function occurrenceKey({ start, isAllDay }: Pick<ZonedEvent, 'start' | 'isAllDay'>): string {
	return isAllDay ? toDate(start) : toDateTime(start.toInstant());
}

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

export function formatEventTimes(event: Pick<ZonedEvent, 'start' | 'end'>): string {
	return timeFormat.formatRange(event.start.epochMilliseconds, event.end.epochMilliseconds);
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const dateTimeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** When an event happens, as a date range for all-day events and a date and time range otherwise */
export function formatEventSpan(event: Pick<ZonedEvent, 'start' | 'end' | 'isAllDay'>): string {
	if (!event.isAllDay) return dateTimeFormat.formatRange(event.start.epochMilliseconds, event.end.epochMilliseconds);
	const lastDay = event.end.subtract({ nanoseconds: 1 }).toPlainDate().toZonedDateTime(event.start.timeZoneId);
	return dateFormat.formatRange(event.start.epochMilliseconds, Math.max(lastDay.epochMilliseconds, event.start.epochMilliseconds));
}

export const CalendarInit = z.object({
	name: z.string(),
	color: Color.nullish(),
	isDefault: z.coerce.boolean().optional(),
});
export interface CalendarInit extends z.infer<typeof CalendarInit> {}

export const CalendarPreferences = z
	.object({
		/** How long before events without reminders of their own to be reminded of them */
		reminders: EarlyReminders.prefault(['PT15M']),
		/** How long before the day of all-day events to be reminded of them, at `all_day_reminder_time` */
		all_day_reminders: EarlyReminders.prefault([]),
		all_day_reminder_time: zt.plainTime().prefault('09:00'),
		/** Whether to be notified of invitations, changes to events the user is invited to, and answers to their invitations */
		invitations: z.boolean().default(true),
	})
	.register(locales.zod, { prefix: 'calendar.preferences' });
export interface CalendarPreferences extends z.infer<typeof CalendarPreferences> {}

appPreferences.set('calendar', CalendarPreferences);

declare module '@axium/core/apps' {
	interface $AppPreferences {
		calendar: typeof CalendarPreferences;
	}
}

export const Calendar = CalendarInit.extend({
	id: z.uuid(),
	userId: z.uuid(),
	created: z.coerce.date(),
	acl: AccessControl.array().optional(),
});
export interface Calendar extends z.infer<typeof Calendar> {}

export interface CalendarPermissionsInfo {
	icon: string;
	list: string;
	perms: Record<string, boolean>;
}

export function getCalPermissionsInfo(
	cal: WithRequired<Calendar, 'acl'>,
	user: Pick<UserInternal, 'id' | 'roles' | 'tags'>
): CalendarPermissionsInfo {
	const ac = cal.acl.find(
		ac =>
			ac.userId == user.id ||
			(ac.role && user.roles.includes(ac.role)) ||
			(ac.tag && user.tags.includes(ac.tag)) ||
			(!ac.userId && !ac.role && !ac.tag)
	);

	if (!ac) throw new Error('No ACL entry available to show permissions');

	const perms = pickPermissions(ac);

	return {
		list: Object.entries(perms)
			.filter(([, v]) => v)
			.map(([k]) => k)
			.join(', '),
		icon: ac.manage ? 'user-gear' : ac.edit ? 'user-pen' : ac.read ? 'user' : 'user-lock',
		perms,
	};
}

const CalendarAPI = {
	'users/:id/calendars': {
		PUT: [CalendarInit.extend({ id: z.uuid().optional() }), Calendar],
		GET: Calendar.required({ acl: true }).array(),
	},
	'calendars/:id': {
		GET: Calendar.required({ acl: true }),
		PATCH: [CalendarInit, Calendar],
		DELETE: Calendar,
	},
	'calendars/:id/events': {
		GET: [EventFilter, Event.array()],
		PUT: [EventInit.extend({ id: z.uuid().optional() }), Event],
	},
	'events/:id': {
		GET: Event,
		PATCH: [EventInit, Event],
		DELETE: Event,
	},
	'events/:id/answer': {
		PUT: [z.object({ status: AttendeeStatus }), Event],
	},
	'events/:id/reminders': {
		PUT: [z.object({ reminders: Reminders.nullable() }), Event],
	},
} as const;

type CalendarAPI = typeof CalendarAPI;

declare module '@axium/core/api' {
	export interface $API extends CalendarAPI {}
}

Object.assign($API, CalendarAPI);

/** An iCalendar date and time in UTC */
export function toDateTime(instant: Temporal.Instant): string {
	return instant.toString({ smallestUnit: 'second' }).replaceAll('-', '').replaceAll(':', '');
}

/** An iCalendar date */
export function toDate(date: Temporal.PlainDate | Temporal.ZonedDateTime): string {
	return date.toString({ calendarName: 'never' }).slice(0, 10).replaceAll('-', '');
}

export type ByDay = 'MO' | 'TU' | 'WE' | 'TH' | 'FR' | 'SA' | 'SU';

export const byDays: ByDay[] = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];

export function toByDay(date: { dayOfWeek: number }): ByDay {
	return byDays[date.dayOfWeek - 1];
}

export interface WeekdayInfo {
	/** From 1 (Monday) to 7 (Sunday) */
	dayOfWeek: number;
	narrow: string;
	short: string;
	rrule: ByDay;
}

/** The days of the week, starting with `firstDay` */
export function weekdays(firstDay: number): WeekdayInfo[] {
	const monday = Temporal.PlainDate.from('2024-01-01');
	return Array.from({ length: 7 }, (_, i) => {
		const date = monday.add({ days: (firstDay - 1 + i) % 7 });
		return {
			dayOfWeek: date.dayOfWeek,
			narrow: date.toLocaleString(undefined, { weekday: 'narrow' }),
			short: date.toLocaleString(undefined, { weekday: 'short' }),
			rrule: toByDay(date),
		};
	});
}

function escapeICS(value: string): string {
	return value.replaceAll('\\', '\\\\').replaceAll('\n', '\\n').replaceAll(/[,;]/g, '\\$&');
}

export function eventToICS(event: ZonedEvent): string {
	const lines: string[] = [
		'BEGIN:VCALENDAR',
		'VERSION:2.0',
		`PRODID:-//Axium//Calendar ${$pkg.version}//EN`,
		'CALSCALE:GREGORIAN',
		'BEGIN:VEVENT',
		'UID:' + event.id,
		'DTSTAMP:' + toDateTime(Temporal.Now.instant()),
		...(event.isAllDay
			? ['DTSTART;VALUE=DATE:' + toDate(event.start), 'DTEND;VALUE=DATE:' + toDate(event.end)]
			: ['DTSTART:' + toDateTime(event.start.toInstant()), 'DTEND:' + toDateTime(event.end.toInstant())]),
		'SUMMARY:' + escapeICS(event.summary),
	];

	if (event.description) lines.push('DESCRIPTION:' + escapeICS(event.description));
	if (event.location) lines.push('LOCATION:' + escapeICS(event.location));

	if (event.attendees) {
		for (const attendee of event.attendees) {
			const name = attendee.name ? `;CN="${attendee.name.replaceAll('"', "'")}"` : '';
			if (attendee.isOrganizer) lines.push(`ORGANIZER${name}:mailto:${attendee.email}`);
			const role = attendee.role ? ';ROLE=' + attendee.role : '';
			lines.push(`ATTENDEE;PARTSTAT=${attendee.status.toUpperCase()}${name}${role}:mailto:${attendee.email}`);
		}
	}

	if (event.recurrence) lines.push('RRULE:' + event.recurrence);
	if (event.recurrenceExcludes?.length) lines.push(`EXDATE${event.isAllDay ? ';VALUE=DATE' : ''}:` + event.recurrenceExcludes.join(','));

	for (const reminder of event.reminders ?? []) {
		const description = 'DESCRIPTION:' + escapeICS(event.summary);
		lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', description, 'TRIGGER:' + reminder.negated().toString(), 'END:VALARM');
	}

	lines.push('END:VEVENT');
	lines.push('END:VCALENDAR');

	return lines.join('\r\n');
}

export function eventFromICS(ics: string): Event {
	throw 'eventFromICS not implemented yet';
}
