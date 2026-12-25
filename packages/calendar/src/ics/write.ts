import { encodeUTF8 } from 'utilium';
import $pkg from '../../package.json' with { type: 'json' };
import { toByDay, toDate, toDateTime, type Attendee, type ZonedEvent } from '../common.js';
import { toStandardRule } from './rule.js';

/** What a message about an event asks its recipients to do, from RFC 5546 */
export type Method = 'REQUEST' | 'REPLY' | 'CANCEL' | 'PUBLISH';

export interface WriteOptions {
	/** Left out for files that aren't sent as messages */
	method?: Method;
	/** The address answers are sent to instead of the organizer's own */
	organizerAddress?: string;
}

function escapeText(value: string): string {
	return value.replaceAll('\\', '\\\\').replaceAll(/\r?\n/g, '\\n').replaceAll(/[,;]/g, '\\$&');
}

/** A parameter value, which can't contain quotes or line breaks */
function quoteParameter(value: string): string {
	return `"${value.replaceAll('"', "'").replaceAll(/\s+/g, ' ')}"`;
}

/** The longest line in bytes, without the line break */
const maxLineLength = 75;

/** Splits a line that is too long, without splitting characters. */
function fold(line: string): string {
	let folded = '',
		length = 0;
	for (const character of line) {
		const size = encodeUTF8(character).length;
		if (length + size > maxLineLength) {
			folded += '\r\n ';
			length = 1;
		}
		folded += character;
		length += size;
	}
	return folded;
}

function offsetText(time: Temporal.ZonedDateTime): string {
	return time.offset.replaceAll(':', '');
}

function localText(time: Temporal.ZonedDateTime): string {
	return toDate(time) + 'T' + time.toPlainTime().toString({ smallestUnit: 'second' }).replaceAll(':', '');
}

/** The part of a time zone's definition that starts with a change of its offset */
function observance(transition: Temporal.ZonedDateTime): string[] {
	const before = transition.subtract({ nanoseconds: 1 });
	const isDaylight = transition.offsetNanoseconds > before.offsetNanoseconds;
	/** The clocks change at the time they showed before */
	const start = transition.toInstant().toZonedDateTimeISO(before.offset);
	const isLast = start.day + 7 > start.daysInMonth;
	const week = isLast ? -1 : Math.ceil(start.day / 7);

	const kind = isDaylight ? 'DAYLIGHT' : 'STANDARD';
	return [
		'BEGIN:' + kind,
		'DTSTART:' + localText(start),
		'TZOFFSETFROM:' + offsetText(before),
		'TZOFFSETTO:' + offsetText(transition),
		`RRULE:FREQ=YEARLY;BYMONTH=${start.month};BYDAY=${week}${toByDay(start)}`,
		'END:' + kind,
	];
}

/** Defines the time zone of an event that repeats, as its clocks change around the time it starts. */
function timeZoneLines(start: Temporal.ZonedDateTime): string[] {
	const latest = start.getTimeZoneTransition('previous');
	const next = start.getTimeZoneTransition('next');
	const isRegular = latest && next && latest.until(next, { largestUnit: 'months' }).months < 12;

	const observances = isRegular
		? [...observance(latest), ...observance(next)]
		: [
				'BEGIN:STANDARD',
				'DTSTART:19700101T000000',
				'TZOFFSETFROM:' + offsetText(start),
				'TZOFFSETTO:' + offsetText(start),
				'END:STANDARD',
			];

	return ['BEGIN:VTIMEZONE', 'TZID:' + start.timeZoneId, ...observances, 'END:VTIMEZONE'];
}

function attendeeLine({ name, email, status, isOrganizer }: Attendee, organizerAddress?: string): string {
	const parameters = ['CUTYPE=INDIVIDUAL', 'ROLE=REQ-PARTICIPANT', 'PARTSTAT=' + status.toUpperCase()];
	if (status == 'needs-action') parameters.push('RSVP=TRUE');
	if (name) parameters.push('CN=' + quoteParameter(name));
	return `ATTENDEE;${parameters.join(';')}:mailto:${isOrganizer ? (organizerAddress ?? email) : email}`;
}

/** Writes an event as an iCalendar file, which may be a message to its attendees or organizer. */
export function eventToICS(event: ZonedEvent, { method, organizerAddress }: WriteOptions = {}): string {
	const { isAllDay } = event;
	const start = event.start.withTimeZone(event.timeZone ?? event.start.timeZoneId);
	const end = event.end.withTimeZone(start.timeZoneId);
	const hasTimeZone = !isAllDay && !!event.recurrence && start.timeZoneId != 'UTC';

	const timeLine = (name: string, time: Temporal.ZonedDateTime) =>
		isAllDay
			? `${name};VALUE=DATE:${toDate(time)}`
			: hasTimeZone
				? `${name};TZID=${time.timeZoneId}:${localText(time)}`
				: `${name}:${toDateTime(time.toInstant())}`;

	const lines: string[] = [
		'BEGIN:VCALENDAR',
		'VERSION:2.0',
		`PRODID:-//Axium//Calendar ${$pkg.version}//EN`,
		'CALSCALE:GREGORIAN',
		...(method ? ['METHOD:' + method] : []),
		...(hasTimeZone ? timeZoneLines(start) : []),
		'BEGIN:VEVENT',
		'UID:' + (event.uid ?? event.id),
		'DTSTAMP:' + toDateTime(Temporal.Now.instant()),
		'SEQUENCE:' + (event.sequence ?? 0),
		'STATUS:' + (method == 'CANCEL' ? 'CANCELLED' : 'CONFIRMED'),
		...(isAllDay
			? [timeLine('DTSTART', event.start), timeLine('DTEND', event.end)]
			: [timeLine('DTSTART', start), timeLine('DTEND', end)]),
		'SUMMARY:' + escapeText(event.summary),
	];

	if (event.description) lines.push('DESCRIPTION:' + escapeText(event.description));
	if (event.location) lines.push('LOCATION:' + escapeText(event.location));

	const organizer = event.attendees.find(attendee => attendee.isOrganizer);
	if (organizer) {
		const name = organizer.name ? ';CN=' + quoteParameter(organizer.name) : '';
		lines.push(`ORGANIZER${name}:mailto:${organizerAddress ?? organizer.email}`);
	}
	for (const attendee of event.attendees) lines.push(attendeeLine(attendee, organizerAddress));

	const dateParameter = isAllDay ? ';VALUE=DATE' : '';
	if (event.recurrenceKey) lines.push(`RECURRENCE-ID${dateParameter}:${event.recurrenceKey}`);
	if (event.recurrence) lines.push('RRULE:' + toStandardRule(event.recurrence, start.timeZoneId, isAllDay));
	if (event.recurrenceExcludes?.length) lines.push(`EXDATE${dateParameter}:` + event.recurrenceExcludes.join(','));

	// Reminders are the user's own
	for (const reminder of method ? [] : (event.reminders ?? [])) {
		const description = 'DESCRIPTION:' + escapeText(event.summary);
		lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', description, 'TRIGGER:' + reminder.negated().toString(), 'END:VALARM');
	}

	lines.push('END:VEVENT', 'END:VCALENDAR', '');
	return lines.map(fold).join('\r\n');
}
