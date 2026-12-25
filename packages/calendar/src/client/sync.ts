import { fetchAPI } from '@axium/client/requests';
import { changedFields, defineChange, deleted, saved, schemas, type LocalObjects, type SyncStore } from '@axium/client/sync';
import { text } from '@james-pre/locales';
import { omit, type WithRequired } from 'utilium';
import * as z from 'zod';
import {
	AttendeeInit,
	AttendeeStatus,
	Calendar,
	CalendarInit,
	Event,
	EventInit,
	Reminders,
	toZonedEvent,
	type Attendee,
	type ZonedEvent,
} from '../common.js';
import { toEventInit, type EventInitProp } from './index.js';
import { movedExcludes } from './recurrence.js';

declare module '@axium/client/sync' {
	interface $Objects {
		calendars: Calendar;
		events: Event;
	}
}

schemas.set('calendars', Calendar);
schemas.set('events', Event);

/** The types a sync store needs for the functions here */
export const syncedTypes = ['calendars', 'events'];

/** Brings calendars and events up to date, including calendars that started or stopped being shared. */
export async function pullCalendars(sync: SyncStore, userId: string): Promise<void> {
	await sync.pull();

	// Changes to who calendars are shared with aren't synced
	const calendars = await fetchAPI('GET', 'users/:id/calendars', {}, userId);
	const known = new Set(sync.getSynced('calendars').map(({ id }) => id));
	const isSame = calendars.length == known.size && calendars.every(({ id }) => known.has(id));
	if (isSame) sync.put('calendars', ...calendars);
	else await sync.pull(true);
}

/** The ID of the calendar that events are shown in when the user is only invited to them */
export const invitationsId = 'invitations';

/** The user's calendars, along with one for events they are invited to when there are any */
export function withInvitations(calendars: Calendar[], events: Event[]): Calendar[] {
	const known = new Set(calendars.map(({ id }) => id));
	if (events.every(({ calId }) => known.has(calId))) return calendars;
	const invitations = { id: invitationsId, userId: '', name: text('calendar.invitations'), created: new Date(0), acl: [] };
	return [...calendars, invitations];
}

/** @param calendars from {@link withInvitations} */
export function zonedEvents(events: Event[], calendars: Calendar[], timeZone: string): ZonedEvent[] {
	const byId = new Map(calendars.map(calendar => [calendar.id, calendar]));
	return events.map(event => toZonedEvent({ ...event, calendar: byId.get(event.calId) ?? byId.get(invitationsId) }, timeZone));
}

/** The user's place among an event's attendees, if they are invited */
export function invitationOf({ attendees }: Pick<Event, 'attendees'>, userId: string): Attendee | undefined {
	return attendees.find(attendee => attendee.userId == userId);
}

/** What the server needs to save an event as it is, without the user's reminders since those stay the same when left out */
function initOf(event: Event): EventInit {
	const attendees = AttendeeInit.array().parse(event.attendees);
	return { ...omit(event, 'id', 'created', 'calendar', 'reminders'), attendees, sendEmails: false };
}

/** Fields that only make sense together, so a change to one keeps the others from being changed by someone else */
const scheduleFields = ['start', 'end', 'isAllDay', 'recurrence', 'recurrenceExcludes', 'timeZone'] as const;

const EventChanges = EventInit.partial();
type EventChanges = z.infer<typeof EventChanges>;

function changedEvent(objects: LocalObjects, id: string, changes: Partial<Event>): void {
	const event = objects.find('events', id);
	if (event) objects.put('events', { ...event, ...changes });
}

function attendeesFrom(inits: AttendeeInit[], eventId: string, current: Attendee[] = []): Attendee[] {
	const answers = new Map(current.map(({ email, status }) => [email, status]));
	return inits.map(init => ({ ...init, eventId, status: init.status ?? answers.get(init.email) ?? 'needs-action' }));
}

const createEvent = defineChange('calendar.create_event', {
	input: z.object({ id: z.uuid(), init: EventInit }),
	apply(objects, { id, init }, created) {
		const event = omit(init, 'sendEmails', 'recurrenceUpdateAll');
		objects.put('events', { ...event, id, created, attendees: attendeesFrom(init.attendees, id) });
	},
	async send({ id, init }) {
		const event = await fetchAPI('PUT', 'calendars/:id/events', { ...init, id }, init.calId);
		return { ...saved('events', event), id: event.id };
	},
});

const updateEventChange = defineChange('calendar.update_event', {
	input: z.object({ id: z.uuid(), changes: EventChanges }),
	apply(objects, { id, changes }) {
		const event = objects.find('events', id);
		if (!event) return;
		const attendees = changes.attendees ? attendeesFrom(changes.attendees, id, event.attendees) : event.attendees;
		objects.put('events', { ...event, ...omit(changes, 'sendEmails', 'recurrenceUpdateAll'), attendees });
	},
	async send({ id, changes }, objects) {
		const current = objects.find('events', id) ?? (await fetchAPI('GET', 'events/:id', {}, id));
		return saved('events', await fetchAPI('PATCH', 'events/:id', { ...initOf(current), ...changes }, id));
	},
	merge(previous, next) {
		if (previous.id == next.id) return { id: next.id, changes: { ...previous.changes, ...next.changes } };
	},
});

const excludeChange = defineChange('calendar.exclude_occurrence', {
	input: z.object({ id: z.uuid(), key: z.string() }),
	apply(objects, { id, key }) {
		const excluded = objects.find('events', id)?.recurrenceExcludes ?? [];
		if (!excluded.includes(key)) changedEvent(objects, id, { recurrenceExcludes: [...excluded, key] });
	},
	async send({ id, key }, objects) {
		const current = objects.find('events', id) ?? (await fetchAPI('GET', 'events/:id', {}, id));
		const recurrenceExcludes = [...new Set([...(current.recurrenceExcludes ?? []), key])];
		return saved('events', await fetchAPI('PATCH', 'events/:id', { ...initOf(current), recurrenceExcludes }, id));
	},
});

const answerChange = defineChange('calendar.answer', {
	input: z.object({ id: z.uuid(), userId: z.uuid(), status: AttendeeStatus }),
	apply(objects, { id, userId, status }) {
		const attendees = objects.find('events', id)?.attendees ?? [];
		changedEvent(objects, id, { attendees: attendees.map(other => (other.userId == userId ? { ...other, status } : other)) });
	},
	send: async ({ id, status }) => saved('events', await fetchAPI('PUT', 'events/:id/answer', { status }, id)),
	merge: (previous, next) => (previous.id == next.id ? next : undefined),
});

const remindersChange = defineChange('calendar.set_reminders', {
	input: z.object({ id: z.uuid(), reminders: Reminders.nullable() }),
	apply: (objects, { id, reminders }) => changedEvent(objects, id, { reminders }),
	send: async ({ id, reminders }) => saved('events', await fetchAPI('PUT', 'events/:id/reminders', { reminders }, id)),
	merge: (previous, next) => (previous.id == next.id ? next : undefined),
});

/** An event and the ones that replace its occurrences, or a calendar and its events */
function withDependents(objects: LocalObjects, id: string): string[] {
	const dependents = objects.all().filter(object => object.recurrenceId == id || object.calId == id);
	return [id, ...dependents.map(object => object.id)];
}

const deleteEventChange = defineChange('calendar.delete_event', {
	input: z.object({ id: z.uuid() }),
	apply: (objects, { id }) => objects.remove(...withDependents(objects, id)),
	send: ({ id }, objects) => deleted(fetchAPI('DELETE', 'events/:id', {}, id), ...withDependents(objects, id)),
});

/** The user's other calendars that stop being the default once another one is */
function previousDefaults(objects: LocalObjects, { id, userId }: Pick<Calendar, 'id' | 'userId'>): Calendar[] {
	return objects
		.get('calendars')
		.filter(other => other.id != id && other.userId == userId && other.isDefault)
		.map(other => ({ ...other, isDefault: false }));
}

const createCalendar = defineChange('calendar.create', {
	input: z.object({ id: z.uuid(), userId: z.uuid(), init: CalendarInit }),
	apply(objects, { id, userId, init }, created) {
		const isDefault = !objects.get('calendars').some(other => other.userId == userId);
		objects.put('calendars', { ...init, id, userId, created, isDefault, acl: [] });
	},
	async send({ id, userId, init }) {
		const calendar = await fetchAPI('PUT', 'users/:id/calendars', { ...init, id }, userId);
		return { ...saved('calendars', { ...calendar, acl: [] }), id: calendar.id };
	},
});

const updateCalendar = defineChange('calendar.update', {
	input: z.object({ id: z.uuid(), changes: CalendarInit.partial() }),
	apply(objects, { id, changes }) {
		const calendar = objects.find('calendars', id);
		if (!calendar) return;
		if (changes.isDefault) objects.put('calendars', ...previousDefaults(objects, calendar));
		objects.put('calendars', { ...calendar, ...changes });
	},
	async send({ id, changes }, objects) {
		const current = objects.find('calendars', id) ?? (await fetchAPI('GET', 'calendars/:id', {}, id));
		const calendar = await fetchAPI('PATCH', 'calendars/:id', { name: current.name, color: current.color, ...changes }, id);
		const others = changes.isDefault ? previousDefaults(objects, calendar) : [];
		return saved('calendars', ...others, { ...calendar, acl: current.acl ?? [] });
	},
});

const deleteCalendarChange = defineChange('calendar.delete', {
	input: z.object({ id: z.uuid() }),
	apply: (objects, { id }) => objects.remove(...withDependents(objects, id)),
	send: ({ id }, objects) => deleted(fetchAPI('DELETE', 'calendars/:id', {}, id), ...withDependents(objects, id)),
});

/** Creates an event, or updates the one with `id`. */
export async function saveEvent(sync: SyncStore, init: EventInit, id?: string): Promise<Event> {
	const wanted = EventInit.parse(init);

	if (!id) {
		id = crypto.randomUUID();
		await sync.change(createEvent, { id, init: wanted });
		return sync.find('events', id)!;
	}

	const current = sync.find('events', id);
	const { sendEmails, timeZone } = wanted;
	const before = current && { ...initOf(current), reminders: current.reminders, timeZone: current.timeZone ?? timeZone, sendEmails };
	const changes: EventChanges = before ? changedFields(before, wanted) : wanted;
	if ('attendees' in changes) changes.sendEmails = sendEmails;
	if (scheduleFields.some(field => field in changes))
		for (const field of scheduleFields) Object.assign(changes, { [field]: wanted[field] });
	if (Object.keys(changes).length) await sync.change(updateEventChange, { id, changes });
	return sync.find('events', id)!;
}

/** Answers an invitation. */
export async function answerEvent(sync: SyncStore, id: string, userId: string, status: AttendeeStatus): Promise<void> {
	await sync.change(answerChange, { id, userId, status });
}

/** Changes when the user is reminded of an event, which goes by their preferences with `null`. */
export async function setReminders(sync: SyncStore, id: string, reminders: Reminders | null): Promise<void> {
	await sync.change(remindersChange, { id, reminders });
}

export async function deleteEvent(sync: SyncStore, id: string): Promise<void> {
	await sync.change(deleteEventChange, { id });
}

/** The parts of an event that can be edited */
export function editableEvent(event: ZonedEvent): EventInitProp {
	const attendees = event.attendees.map(attendee => ({ ...attendee }));
	return { ...omit(event, 'calendar', 'id', 'created'), attendees };
}

/** Stops a recurring event from happening at one of its times, which is identified by `occurrenceKey`. */
export async function excludeOccurrence(sync: SyncStore, source: Pick<ZonedEvent, 'id'>, key: string): Promise<void> {
	await sync.change(excludeChange, { id: source.id, key });
}

/** Replaces one time a recurring event happens with an event of its own. */
export async function replaceOccurrence(sync: SyncStore, source: ZonedEvent, key: string, init: EventInitProp): Promise<Event> {
	const replacement = { ...init, recurrence: null, recurrenceExcludes: [], recurrenceId: source.id, uid: null };
	const saved = await saveEvent(sync, toEventInit(replacement));
	await excludeOccurrence(sync, source, key);
	return saved;
}

/**
 * Saves changes to an event, or only to one time it happens.
 * @param occurrence Identifies the time to change, from `occurrenceKey`
 */
export async function updateEvent(sync: SyncStore, source: ZonedEvent, init: EventInitProp, occurrence?: string): Promise<Event> {
	if (occurrence) return await replaceOccurrence(sync, source, occurrence, init);
	const isMoved = !init.start.equals(source.start) || init.isAllDay != source.isAllDay;
	const recurrenceExcludes = isMoved ? movedExcludes(source, init) : init.recurrenceExcludes;
	return await saveEvent(sync, toEventInit({ ...init, recurrenceExcludes }), source.id);
}

/** Creates a calendar, or updates an existing one. */
export async function saveCalendar(sync: SyncStore, userId: string, init: CalendarInit, existing?: Calendar): Promise<Calendar> {
	if (existing) {
		await sync.change(updateCalendar, { id: existing.id, changes: init });
		return sync.find('calendars', existing.id)!;
	}
	const id = crypto.randomUUID();
	await sync.change(createCalendar, { id, userId, init });
	return sync.find('calendars', id)!;
}

/** Makes a calendar the one its owner's new events go in. */
export async function makeDefault(sync: SyncStore, { id }: Calendar): Promise<void> {
	await sync.change(updateCalendar, { id, changes: { isDefault: true } });
}

export async function deleteCalendar(sync: SyncStore, id: string): Promise<void> {
	await sync.change(deleteCalendarChange, { id });
}
