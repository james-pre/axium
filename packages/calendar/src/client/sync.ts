import { fetchAPI } from '@axium/client/requests';
import { schemas, type SyncStore } from '@axium/client/sync';
import { text } from '@james-pre/locales';
import { omit, type WithRequired } from 'utilium';
import {
	Calendar,
	Event,
	toZonedEvent,
	type Attendee,
	type AttendeeStatus,
	type CalendarInit,
	type EventInit,
	type Reminders,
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
	const known = new Set(sync.get('calendars').map(({ id }) => id));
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

/* Changes, which are kept once the server has accepted them */

/** Creates an event, or updates the one with `id`. */
export async function saveEvent(sync: SyncStore, init: EventInit, id?: string): Promise<Event> {
	const saved = await sync.write(() =>
		id ? fetchAPI('PATCH', 'events/:id', init, id) : fetchAPI('PUT', 'calendars/:id/events', init, init.calId)
	);
	sync.put('events', saved);
	return saved;
}

/** Answers an invitation. */
export async function answerEvent(sync: SyncStore, id: string, status: AttendeeStatus): Promise<void> {
	sync.put('events', await sync.write(() => fetchAPI('PUT', 'events/:id/answer', { status }, id)));
}

/** Changes when the user is reminded of an event, which goes by their preferences with `null`. */
export async function setReminders(sync: SyncStore, id: string, reminders: Reminders | null): Promise<void> {
	sync.put('events', await sync.write(() => fetchAPI('PUT', 'events/:id/reminders', { reminders }, id)));
}

/** Deletes an event, including when the server already has. */
export async function deleteEvent(sync: SyncStore, id: string): Promise<void> {
	await sync.write(() =>
		fetchAPI('DELETE', 'events/:id', {}, id).catch(error => {
			if (error?.status != 404) throw error;
		})
	);
	const replacements = sync.get('events').filter(event => event.recurrenceId == id);
	sync.remove(id, ...replacements.map(event => event.id));
}

/** The parts of an event that can be edited */
export function editableEvent(event: ZonedEvent): EventInitProp {
	const attendees = event.attendees.map(attendee => ({ ...attendee }));
	return { ...omit(event, 'calendar', 'id', 'created'), attendees };
}

/** Stops a recurring event from happening at one of its times, which is identified by `occurrenceKey`. */
export async function excludeOccurrence(sync: SyncStore, source: ZonedEvent, key: string): Promise<void> {
	if (source.recurrenceExcludes?.includes(key)) return;
	const recurrenceExcludes = [...(source.recurrenceExcludes ?? []), key];
	await saveEvent(sync, toEventInit({ ...editableEvent(source), recurrenceExcludes }), source.id);
}

/** Replaces one time a recurring event happens with an event of its own. */
export async function replaceOccurrence(sync: SyncStore, source: ZonedEvent, key: string, init: EventInitProp): Promise<Event> {
	const replacement = { ...init, recurrence: null, recurrenceExcludes: [], recurrenceId: source.id };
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
export async function saveCalendar(
	sync: SyncStore,
	userId: string,
	init: CalendarInit,
	existing?: Calendar
): Promise<WithRequired<Calendar, 'acl'>> {
	const saved = await sync.write(() =>
		existing ? fetchAPI('PATCH', 'calendars/:id', init, existing.id) : fetchAPI('PUT', 'users/:id/calendars', init, userId)
	);
	const calendar = { ...saved, acl: existing?.acl ?? [] };
	sync.put('calendars', calendar);
	return calendar;
}

/** Makes a calendar the one its owner's new events go in. */
export async function makeDefault(sync: SyncStore, calendar: Calendar): Promise<void> {
	const { name, color, userId } = calendar;
	await saveCalendar(sync, userId, { name, color, isDefault: true }, calendar);
	const others = sync.get('calendars').filter(other => other.id != calendar.id && other.userId == userId && other.isDefault);
	if (others.length) sync.put('calendars', ...others.map(other => ({ ...other, isDefault: false })));
}

export async function deleteCalendar(sync: SyncStore, id: string): Promise<void> {
	await sync.write(() => fetchAPI('DELETE', 'calendars/:id', {}, id));
	const contained = sync.get('events').filter(event => event.calId == id);
	sync.remove(id, ...contained.map(event => event.id));
}
