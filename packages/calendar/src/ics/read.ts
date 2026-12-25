import ICAL from 'ical.js';
import * as z from 'zod';
import {
	attendeeStatuses,
	EventData,
	Reminders,
	toDate,
	toDateTime,
	type Attendee,
	type AttendeeStatus,
	type EventData as EventDetails,
} from '../common.js';
import { fromStandardRule } from './rule.js';

/** An event from another calendar service */
export interface ForeignEvent extends Omit<EventDetails, 'calId' | 'uid' | 'recurrenceId'> {
	uid: string;
	sequence: number;
	/** When this version of the event was written */
	stamp: Date | null;
	/** The original start of the occurrence this replaces */
	recurrenceKey: string | null;
	attendees: Omit<Attendee, 'eventId'>[];
	isCanceled: boolean;
}

export interface ForeignCalendar {
	/** What a message asks its recipient to do, like `REQUEST`. Files usually have none. */
	method: string | null;
	events: ForeignEvent[];
}

/** The longest file that is read, in characters */
const maxLength = 10_000_000;

function isTimeZone(name: string): boolean {
	try {
		new Intl.DateTimeFormat('en', { timeZone: name });
		return true;
	} catch {
		return false;
	}
}

/** Finds a time zone with the same clocks for a year as one that is only known by its definition in the file, trying `preferred` first. */
function matchTimeZone(zone: ICAL.Timezone, start: Temporal.PlainDateTime, preferred: string): string | null {
	const samples = Array.from({ length: 12 }, (_, i) => {
		const time = start.add({ months: i });
		const { year, month, day, hour, minute } = time;
		const offset = zone.utcOffset(new ICAL.Time({ year, month, day, hour, minute, second: 0, isDate: false }, zone));
		return { time, offset };
	});
	const names = typeof Intl.supportedValuesOf == 'function' ? Intl.supportedValuesOf('timeZone') : [];
	const isSame = (name: string) => samples.every(({ time, offset }) => time.toZonedDateTime(name).offsetNanoseconds / 1e9 == offset);
	return [preferred, ...names].find(isSame) ?? null;
}

interface ReadTime {
	/** All-day times are midnight in the reader's time zone */
	time: Temporal.ZonedDateTime;
	isDate: boolean;
	timeZone: string;
}

class Reader {
	constructor(
		/** Used for times that don't have one */
		private readonly timeZone: string
	) {}

	time(value: ICAL.Time, name?: string): ReadTime {
		const plain = Temporal.PlainDateTime.from({
			year: value.year,
			month: value.month,
			day: value.day,
			hour: value.isDate ? 0 : value.hour,
			minute: value.isDate ? 0 : value.minute,
		});
		if (value.isDate) return { time: plain.toZonedDateTime(this.timeZone), isDate: true, timeZone: this.timeZone };
		if (value.zone == ICAL.Timezone.utcTimezone) return { time: plain.toZonedDateTime('UTC'), isDate: false, timeZone: 'UTC' };
		if (name && isTimeZone(name)) return { time: plain.toZonedDateTime(name), isDate: false, timeZone: name };

		const known = name && ICAL.TimezoneService.has(name) ? ICAL.TimezoneService.get(name) : null;
		const matched = known && matchTimeZone(known, plain, this.timeZone);
		if (matched) return { time: plain.toZonedDateTime(matched), isDate: false, timeZone: matched };
		if (known)
			return {
				time: value.toJSDate().toTemporalInstant().toZonedDateTimeISO(this.timeZone),
				isDate: false,
				timeZone: this.timeZone,
			};
		return { time: plain.toZonedDateTime(this.timeZone), isDate: false, timeZone: this.timeZone };
	}

	times(property: ICAL.Property): ReadTime[] {
		const name = property.getFirstParameter('tzid');
		return property.getValues().flatMap(value => (value instanceof ICAL.Time ? [this.time(value, name)] : []));
	}

	/** Identifies an occurrence like `occurrenceKey` */
	key({ time, isDate }: ReadTime, isAllDay: boolean): string {
		return isAllDay || isDate ? toDate(time) : toDateTime(time.toInstant());
	}
}

function textOf(component: ICAL.Component, name: string, maxLength: number): string | null {
	const value = component.getFirstPropertyValue(name);
	return typeof value == 'string' && value.trim() ? value.trim().slice(0, maxLength).toWellFormed() : null;
}

function toStatus(value?: string): AttendeeStatus {
	return attendeeStatuses.find(status => status == value?.toLowerCase()) ?? 'needs-action';
}

function toPerson(property: ICAL.Property): Omit<Attendee, 'eventId'> | null {
	const value = String(property.getFirstValue()).replace(/^mailto:/i, '');
	const email = [value, property.getFirstParameter('email')].find(address => z.email().safeParse(address).success);
	if (!email) return null;
	const name = property.getFirstParameter('cn')?.slice(0, 255).toWellFormed();
	return {
		email,
		name: name && name != email ? name : null,
		status: toStatus(property.getFirstParameter('partstat')),
		role: property.getFirstParameter('role') ?? null,
		isOrganizer: false,
	};
}

/** The organizer first, then everyone else once */
function peopleIn(component: ICAL.Component): Omit<Attendee, 'eventId'>[] {
	const people = new Map<string, Omit<Attendee, 'eventId'>>();
	const organizerProperty = component.getFirstProperty('organizer');
	const organizer = organizerProperty && toPerson(organizerProperty);
	if (organizer) people.set(organizer.email.toLowerCase(), { ...organizer, status: 'accepted', isOrganizer: true });

	for (const property of component.getAllProperties('attendee')) {
		const person = toPerson(property);
		if (!person) continue;
		const key = person.email.toLowerCase();
		const existing = people.get(key);
		if (existing) people.set(key, { ...person, name: person.name ?? existing.name, isOrganizer: existing.isOrganizer });
		else people.set(key, person);
	}
	return Array.from(people.values());
}

function remindersIn(component: ICAL.Component): Reminders | null {
	const reminders = component.getAllSubcomponents('valarm').flatMap(alarm => {
		const trigger = alarm.getFirstPropertyValue('trigger');
		return trigger instanceof ICAL.Duration ? [Temporal.Duration.from(trigger.toString()).negated().toString()] : [];
	});
	if (!reminders.length) return null;
	return Reminders.safeParse([...new Set(reminders)].slice(0, 5)).data ?? null;
}

function toEvent(component: ICAL.Component, reader: Reader): ForeignEvent | null {
	const uid = component.getFirstPropertyValue('uid');
	const startProperty = component.getFirstProperty('dtstart');
	const start = startProperty && reader.times(startProperty)[0];
	if (!start || typeof uid != 'string' || !uid || uid.length > 1000) return null;

	const isAllDay = start.isDate;
	const endProperty = component.getFirstProperty('dtend');
	const duration = component.getFirstPropertyValue('duration');
	const end =
		(endProperty && reader.times(endProperty)[0]?.time) ??
		(duration instanceof ICAL.Duration
			? start.time.add(Temporal.Duration.from(duration.toString()))
			: start.time.add({ days: isAllDay ? 1 : 0 }));

	const replacedProperty = component.getFirstProperty('recurrence-id');
	const replaced = replacedProperty && reader.times(replacedProperty)[0];
	const excludes = component.getAllProperties('exdate').flatMap(property => reader.times(property));
	const stamp = component.getFirstPropertyValue('dtstamp');
	const rule = component.getFirstPropertyValue('rrule')?.toString();

	const { data } = EventData.omit({ calId: true, reminders: true }).safeParse({
		summary: textOf(component, 'summary', 250) ?? '',
		description: textOf(component, 'description', 10_000),
		location: textOf(component, 'location', 250),
		start: new Date(start.time.epochMilliseconds),
		end: new Date(Math.max(end.epochMilliseconds, start.time.epochMilliseconds)),
		isAllDay,
		timeZone: isAllDay ? null : start.timeZone,
		recurrence: rule ? fromStandardRule(rule, start.timeZone, isAllDay).slice(0, 1000) : null,
		recurrenceExcludes: excludes.map(excluded => reader.key(excluded, isAllDay)).slice(-100),
	});
	if (!data) return null;

	return {
		...data,
		uid,
		sequence: Number(component.getFirstPropertyValue('sequence')) || 0,
		stamp: stamp instanceof ICAL.Time ? stamp.toJSDate() : null,
		recurrenceKey: replaced ? reader.key(replaced, isAllDay) : null,
		attendees: peopleIn(component),
		reminders: remindersIn(component),
		isCanceled: component.getFirstPropertyValue('status') == 'CANCELLED',
	};
}

/**
 * Reads the events in an iCalendar file, skipping ones that aren't valid.
 * @param timeZone Used for all-day events and times without a time zone
 * @throws if the file isn't an iCalendar file
 */
export function readICS(ics: string, timeZone: string): ForeignCalendar {
	if (ics.length > maxLength) throw new Error('The calendar file is too large');

	const parsed = ICAL.parse(ics.trim()) as unknown[];
	const roots = (typeof parsed[0] == 'string' ? [parsed] : (parsed as unknown[][])).map(data => new ICAL.Component(data as any));
	const calendars = roots.filter(root => root.name == 'vcalendar');
	if (!calendars.length) throw new Error('This is not a calendar file');

	const reader = new Reader(timeZone);
	const events: ForeignEvent[] = [];

	try {
		for (const calendar of calendars) {
			for (const zone of calendar.getAllSubcomponents('vtimezone')) ICAL.TimezoneService.register(zone);
			for (const component of calendar.getAllSubcomponents('vevent')) {
				const event = toEvent(component, reader);
				if (event) events.push(event);
			}
		}
	} finally {
		// Definitions with the same name differ between files
		ICAL.TimezoneService.reset();
	}

	const method = calendars[0].getFirstPropertyValue('method');
	return { method: typeof method == 'string' ? method.toUpperCase() : null, events };
}
