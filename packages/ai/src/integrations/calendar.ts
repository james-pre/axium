import { occurrencesOf } from '@axium/calendar/client/occurrences';
import { movedExcludes, recurrenceText } from '@axium/calendar/client/recurrence';
import { parseRule } from '@axium/calendar/client/rrule';
import * as cal from '@axium/calendar/common';
import type {} from '@axium/email/common';
import { omit } from 'utilium';
import * as z from 'zod';
import * as tools from '../tools.js';

const maxListed = 50;

/** Characters of a description shown when listing */
const maxDescription = 500;

const Id = z.uuid().describe("The event's ID, from list_events");
const Time = z.string().min(10).max(40);
const Occurrence = Time.optional().describe(
	'For repeating events, the listed `start` of the one time to change. Without it, every time is changed.'
);

const timeFormat = "In the user's time zone, e.g. 2026-03-05T14:30, or only a date for all-day events, e.g. 2026-03-05";

const fields = {
	title: z.string().min(1).max(250),
	start: Time.describe(timeFormat),
	end: Time.describe('Same format as `start`. For all-day events, the last day. Defaults to an hour or a day.'),
	location: z.string().max(250),
	description: z.string().max(10_000),
	repeat: z.string().max(500).describe('An iCalendar RRULE, e.g. FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20260531T235959Z'),
	calendar: z.string().max(100).describe("A calendar's ID or exact name. Defaults to the user's default calendar."),
};

interface Moment {
	time: Temporal.ZonedDateTime;
	/** Whether it is a whole day */
	isDate: boolean;
}

/** Reads a local date or time from the model, which may have an offset */
function parseTime(input: string, timeZone: string): Moment {
	const value = input.trim();
	try {
		if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return { time: Temporal.PlainDate.from(value).toZonedDateTime(timeZone), isDate: true };
		if (/(z|[+-]\d{2}(:?\d{2})?)(\[.*\])?$/i.test(value.slice(10)))
			return { time: Temporal.Instant.from(value).toZonedDateTimeISO(timeZone), isDate: false };
		return { time: Temporal.PlainDateTime.from(value).toZonedDateTime(timeZone), isDate: false };
	} catch {
		throw new Error(`"${input}" is not a date or time. ${timeFormat}`);
	}
}

type Schedule = Pick<cal.ZonedEvent, 'start' | 'end' | 'isAllDay'>;

/** @param length How long the event is when there is no end */
function schedule(startInput: string, endInput: string | undefined, timeZone: string, length?: Temporal.Duration): Schedule {
	const { time: start, isDate: isAllDay } = parseTime(startInput, timeZone);
	const end = endInput === undefined ? undefined : parseTime(endInput, timeZone);
	if (end && end.isDate != isAllDay) throw new Error('`start` and `end` must both be dates, or both have a time');

	const endTime = end ? (isAllDay ? end.time.add({ days: 1 }) : end.time) : start.add(length ?? (isAllDay ? { days: 1 } : { hours: 1 }));
	if (Temporal.ZonedDateTime.compare(endTime, start) < 0) throw new Error('The event ends before it starts');
	return { start, end: endTime, isAllDay };
}

function checkRepeat(repeat: string, start: Temporal.ZonedDateTime): string {
	const rule = repeat.trim().replace(/^RRULE:/i, '');
	if (!parseRule(rule, cal.toRRuleDate(start)))
		throw new Error(`"${repeat}" is not a rule for repeating daily or less often. ${fields.repeat.description}`);
	return rule;
}

function formatTime(time: Temporal.ZonedDateTime, isAllDay: boolean): string {
	return isAllDay ? time.toPlainDate().toString() : time.toPlainDateTime().toString({ smallestUnit: 'minute' });
}

function describe(event: cal.ZonedEvent, userId: string, calendars: cal.Calendar[]) {
	const { id, summary, start, end, isAllDay, location, description, attendees } = event;
	const invited = attendees.find(attendee => attendee.userId == userId && !attendee.isOrganizer);
	return {
		id,
		title: summary,
		weekday: start.toLocaleString('en-US', { weekday: 'long' }),
		start: formatTime(start, isAllDay),
		end: formatTime(isAllDay ? end.subtract({ nanoseconds: 1 }) : end, isAllDay),
		repeats: event.recurrence ? recurrenceText(event) : undefined,
		calendar: calendars.find(calendar => calendar.id == event.calId)?.name,
		location: location || undefined,
		description: description ? description.slice(0, maxDescription) + (description.length > maxDescription ? '…' : '') : undefined,
		attendees: attendees.length
			? attendees.map(({ name, email, status, isOrganizer }) => `${name || email} (${isOrganizer ? 'organizer' : status})`)
			: undefined,
		invitation: invited && { answer: invited.status },
	};
}

async function getCalendars({ api, userId }: tools.Context): Promise<cal.Calendar[]> {
	return await api('GET', 'users/:id/calendars', {}, userId);
}

function findCalendar(calendars: cal.Calendar[], userId: string, idOrName?: string): cal.Calendar {
	const own = calendars.filter(calendar => calendar.userId == userId);
	const name = idOrName?.trim().toLowerCase();
	const found = name
		? calendars.find(calendar => calendar.id == name || calendar.name.trim().toLowerCase() == name)
		: (own.find(calendar => calendar.isDefault) ?? own[0]);
	if (found) return found;
	if (!calendars.length) throw new Error('The user has no calendars. They can create one in the Calendar app.');
	throw new Error(
		`No calendar has the ID or name "${idOrName}". The user's calendars: ${calendars.map(({ name }) => `"${name}"`).join(', ')}`
	);
}

/** The one time a repeating event happens that starts at `input` */
function findOccurrence(source: cal.ZonedEvent, input: string): cal.ZonedEvent {
	if (!source.recurrence) throw new Error('This event does not repeat, so leave out `occurrence`');
	const { time } = parseTime(input, source.start.timeZoneId);
	const found = occurrencesOf(source, time, time.add({ minutes: 1 })).find(({ event }) => event.start.equals(time));
	if (!found) throw new Error(`The event does not happen at ${input}. Use list_events to see when it does.`);
	return found.event;
}

function toInit(event: cal.ZonedEvent, sendEmails: boolean): cal.EventInit {
	const { start, end, ...rest } = omit(event, 'id', 'reminders');
	return { ...rest, start: new Date(start.epochMilliseconds), end: new Date(end.epochMilliseconds), sendEmails };
}

async function getEvent({ api, timeZone }: tools.Context, id: string): Promise<cal.ZonedEvent> {
	return cal.toZonedEvent(await api('GET', 'events/:id', {}, id), timeZone);
}

/** Stops a repeating event from happening once */
async function exclude({ api }: tools.Context, source: cal.ZonedEvent, occurrence: cal.ZonedEvent): Promise<void> {
	const recurrenceExcludes = [...(source.recurrenceExcludes ?? []), cal.occurrenceKey(occurrence)];
	await api('PATCH', 'events/:id', toInit({ ...source, recurrenceExcludes }, false), source.id);
}

tools.add({
	name: 'list_events',
	description:
		"Lists what is on the user's calendars between two dates, including shared calendars and events they are invited to. " +
		'Repeating events are listed once for each time they happen.',
	environment: 'account',
	access: 'read',
	untrusted: true,
	input: z.object({
		from: Time.optional().describe(`${timeFormat}. Defaults to today.`),
		to: Time.optional().describe(
			'Same format, including the whole day for dates. Defaults to a week after `from`, or a year when searching.'
		),
		search: z.string().max(200).optional().describe('Only events with this in their title, location, description or attendees'),
	}),
	async run({ from, to, search }, { api, userId, timeZone }) {
		const start = from ? parseTime(from, timeZone).time : Temporal.Now.zonedDateTimeISO(timeZone).startOfDay();
		const until = to ? parseTime(to, timeZone) : { time: start.add(search ? { years: 1 } : { weeks: 1 }), isDate: false };
		const end = until.isDate ? until.time.add({ days: 1 }) : until.time;
		if (Temporal.ZonedDateTime.compare(end, start) <= 0) throw new Error('`to` must be after `from`');
		if (Temporal.ZonedDateTime.compare(end, start.add({ years: 5 })) > 0) throw new Error('At most 5 years can be listed at once');

		const { objects } = await api('GET', 'sync/init', { types: ['calendars', 'events'] });
		const calendars = cal.Calendar.array().parse(objects.filter(({ $type }) => $type == 'calendars'));
		const events = cal.Event.array().parse(objects.filter(({ $type }) => $type == 'events'));

		const term = search?.toLowerCase();
		const matches = ({ summary, location, description, attendees }: cal.Event) =>
			!term ||
			[summary, location, description, ...attendees.flatMap(({ name, email }) => [name, email])].some(value =>
				value?.toLowerCase().includes(term)
			);

		const found = events
			.filter(matches)
			.flatMap(event => occurrencesOf(cal.toZonedEvent(event, timeZone), start, end))
			.sort((first, second) => Temporal.ZonedDateTime.compare(first.event.start, second.event.start));

		return {
			timeZone,
			events: found.slice(0, maxListed).map(({ event }) => describe(event, userId, calendars)),
			...(found.length > maxListed && { more: `${found.length - maxListed} later events are not shown; list a shorter time` }),
		};
	},
});

tools.add({
	name: 'create_event',
	description: "Adds an event to one of the user's calendars. Use invite_to_event afterwards to invite people.",
	environment: 'account',
	access: 'write',
	approval: 'allow',
	input: z.object({
		title: fields.title,
		start: fields.start,
		end: fields.end.optional(),
		location: fields.location.optional(),
		description: fields.description.optional(),
		repeat: fields.repeat.optional(),
		calendar: fields.calendar.optional(),
	}),
	async run({ title: summary, start, end, location, description, repeat, calendar: idOrName }, context) {
		const { api, userId, timeZone } = context;
		const calendars = await getCalendars(context);
		const calendar = findCalendar(calendars, userId, idOrName);
		const times = schedule(start, end, timeZone);

		const init: cal.EventInit = {
			...times,
			start: new Date(times.start.epochMilliseconds),
			end: new Date(times.end.epochMilliseconds),
			calId: calendar.id,
			summary,
			location,
			description,
			recurrence: repeat ? checkRepeat(repeat, times.start) : undefined,
			timeZone,
			attendees: [],
			sendEmails: false,
		};
		return describe(cal.toZonedEvent(await api('PUT', 'calendars/:id/events', init, calendar.id), timeZone), userId, calendars);
	},
});

tools.add({
	name: 'update_event',
	description:
		'Changes an event. Only the given fields change; moving `start` keeps how long it is. People who were invited are told about the change.',
	environment: 'account',
	access: 'write',
	approval: 'ask',
	input: z.object({
		id: Id,
		occurrence: Occurrence,
		title: fields.title.optional(),
		start: fields.start.optional(),
		end: fields.end.optional(),
		location: fields.location.optional().describe('Empty to remove it'),
		description: fields.description.optional().describe('The new description, or empty to remove it'),
		repeat: fields.repeat.optional().describe('A new iCalendar RRULE, or empty to stop repeating'),
		calendar: fields.calendar.optional().describe('Moves the event to this calendar, by ID or exact name'),
	}),
	async run({ id, occurrence: occurrenceStart, title, start, end, location, description, repeat, calendar }, context) {
		const { api, userId, timeZone } = context;
		if (occurrenceStart && repeat !== undefined) throw new Error('How an event repeats can only be changed without `occurrence`');

		const calendars = await getCalendars(context);
		const source = await getEvent(context, id);
		const current = occurrenceStart ? findOccurrence(source, occurrenceStart) : source;
		const changed = { ...current };

		if (title !== undefined) changed.summary = title;
		if (location !== undefined) changed.location = location || null;
		if (description !== undefined) changed.description = description || null;
		if (calendar !== undefined) changed.calId = findCalendar(calendars, userId, calendar).id;

		if (start !== undefined || end !== undefined) {
			const isSameKind = start === undefined || parseTime(start, timeZone).isDate == current.isAllDay;
			const length = isSameKind ? current.start.until(current.end, { largestUnit: 'days' }) : undefined;
			Object.assign(changed, schedule(start ?? formatTime(current.start, current.isAllDay), end, timeZone, length));
		}

		if (repeat !== undefined) changed.recurrence = repeat ? checkRepeat(repeat, changed.start) : null;

		if (occurrenceStart) {
			const wasEmailed = source.attendees.some(attendee => attendee.invitedFrom);
			const replacement = { ...changed, recurrence: null, recurrenceExcludes: [], recurrenceId: source.id, uid: null };
			const saved = await api('PUT', 'calendars/:id/events', toInit(replacement, wasEmailed), changed.calId);
			await exclude(context, source, current);
			return describe(cal.toZonedEvent(saved, timeZone), userId, calendars);
		}

		if (!changed.start.equals(source.start) || changed.isAllDay != source.isAllDay)
			changed.recurrenceExcludes = movedExcludes(source, changed);
		return describe(cal.toZonedEvent(await api('PATCH', 'events/:id', toInit(changed, false), id), timeZone), userId, calendars);
	},
});

tools.add({
	name: 'delete_event',
	description:
		'Deletes an event permanently, or only one time a repeating event happens. People who were invited are told it is canceled.',
	environment: 'account',
	access: 'write',
	approval: 'ask',
	input: z.object({ id: Id, occurrence: Occurrence }),
	async run({ id, occurrence: occurrenceStart }, context) {
		const source = await getEvent(context, id);
		if (!occurrenceStart) {
			await context.api('DELETE', 'events/:id', {}, id);
			return { deleted: { id, title: source.summary } };
		}

		const occurrence = findOccurrence(source, occurrenceStart);
		await exclude(context, source, occurrence);
		return { deleted: { id, title: source.summary, occurrence: formatTime(occurrence.start, occurrence.isAllDay) } };
	},
});

tools.add({
	name: 'invite_to_event',
	description: 'Invites people to an event by email. Look up addresses first instead of guessing them.',
	environment: 'account',
	access: 'write',
	approval: 'ask',
	input: z.object({
		id: Id,
		emails: z
			.string()
			.max(255)
			.refine(address => z.email().safeParse(address).success, 'Not an email address')
			.array()
			.min(1)
			.max(50),
	}),
	async run({ id, emails }, context) {
		const { api, userId, timeZone } = context;
		const { address } = await api('GET', 'users/:id/calendars/email', {}, userId);
		if (!address) throw new Error('This server can not send invitations by email');

		const event = await api('GET', 'events/:id', {}, id);
		const invited = new Set(event.attendees.map(({ email }) => email.toLowerCase()));
		const added = [...new Set(emails.map(email => email.toLowerCase()))].filter(email => !invited.has(email));
		if (!added.length) throw new Error('These people are already invited');

		const attendees = [...event.attendees, ...added.map(email => ({ email }))];
		const saved = await api('PATCH', 'events/:id', { ...omit(event, 'reminders'), attendees, sendEmails: true }, id);
		return describe(cal.toZonedEvent(saved, timeZone), userId, await getCalendars(context));
	},
});

tools.add({
	name: 'answer_invitation',
	description: 'Tells the organizer of an event whether the user is going.',
	environment: 'account',
	access: 'write',
	approval: 'ask',
	input: z.object({
		id: z.uuid().describe('The ID of the event the user is invited to, or of the email with the invitation'),
		answer: z.literal(['accepted', 'tentative', 'declined']),
	}),
	async run({ id, answer: status }, { api }) {
		try {
			const event = await api('PUT', 'events/:id/answer', { status }, id);
			return { answered: status, event: event.summary };
		} catch (error) {
			const answered = await api('PUT', 'email/:id/invitation', { status }, id).catch(() => null);
			if (!answered?.invitation) throw error;
			return { answered: status, event: answered.invitation.summary };
		}
	},
});
