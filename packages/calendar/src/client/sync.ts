import { fetchAPI } from '@axium/client/requests';
import { schemas, type SyncStore } from '@axium/client/sync';
import { omit, type WithRequired } from 'utilium';
import { Calendar, Event, type CalendarInit, type EventInit, type ZonedEvent } from '../common.js';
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

/* Changes, which are kept once the server has accepted them */

/** Creates an event, or updates the one with `id`. */
export async function saveEvent(sync: SyncStore, init: EventInit, id?: string): Promise<Event> {
	const saved = await sync.write(() =>
		id ? fetchAPI('PATCH', 'events/:id', init, id) : fetchAPI('PUT', 'calendars/:id/events', init, init.calId)
	);
	sync.put('events', saved);
	return saved;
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
