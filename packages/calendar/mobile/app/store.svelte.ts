import { toEventInit, type EventInitProp } from '@axium/calendar/client';
import { occurrencesOf, type Occurrence } from '@axium/calendar/client/occurrences';
import {
	getCalPermissionsInfo,
	toZonedEvent,
	type Calendar,
	type CalendarInit,
	type Event,
	type EventInit,
	type ZonedEvent,
} from '@axium/calendar/common';
import { fetchAPI } from '@axium/client/requests';
import type { SyncStore } from '@axium/client/sync';
import { colorHashHex, encodeColor } from '@axium/core/color';
import type { AccountInfo } from '@axium/mobile/account';
import { ApplicationSettings } from '@nativescript/core';
import { SvelteSet } from 'svelte/reactivity';
import { calendarSync, savedUser, type CurrentUser } from './sync';

export const store = $state<{ calendars: Calendar[]; ready: boolean; timeZone: string }>({
	calendars: [],
	ready: false,
	timeZone: Temporal.Now.timeZoneId(),
});

/** Kept out of `store` since there can be thousands, which are only ever replaced together */
let events = $state.raw<ZonedEvent[]>([]);

let user = $state.raw<CurrentUser>({ id: '', roles: [], tags: [], email: null });

export const currentUser = (): CurrentUser => user;

const hiddenKey = 'calendar.hidden';

/** IDs of calendars whose events aren't shown in this app */
export const hiddenCalendars = new SvelteSet<string>(JSON.parse(ApplicationSettings.getString(hiddenKey, '[]')) as string[]);

export function setHidden(id: string, hidden: boolean): void {
	if (hidden) hiddenCalendars.add(id);
	else hiddenCalendars.delete(id);
	ApplicationSettings.setString(hiddenKey, JSON.stringify([...hiddenCalendars]));
}

let sync: SyncStore | undefined;

function render(account: AccountInfo): void {
	user = savedUser(account);
	store.calendars = (sync?.get('calendars') ?? []).toSorted(
		(first, second) =>
			+(second.userId == user.id) - +(first.userId == user.id) ||
			+!!second.isDefault - +!!first.isDefault ||
			first.name.localeCompare(second.name)
	);
	const calendars = new Map(store.calendars.map(calendar => [calendar.id, calendar]));
	events = (sync?.get('events') ?? []).flatMap(event => {
		const calendar = calendars.get(event.calId);
		return calendar ? toZonedEvent({ ...event, calendar }, store.timeZone) : [];
	});
	store.ready = !!sync?.ready;
}

/**
 * Shows the account's calendars, starting with the ones saved on the device.
 * @returns a function that stops showing changes
 */
export function openCalendars(account: AccountInfo): { refresh(): void; stop(): void } {
	sync = calendarSync(account);
	const refresh = () => {
		store.timeZone = Temporal.Now.timeZoneId();
		render(account);
	};
	refresh();
	return { refresh, stop: sync.onChange(() => render(account)) };
}

export function findEvent(id: string): ZonedEvent | undefined {
	return events.find(event => event.id == id);
}

/** Rules out most events quickly, before working out when they happen exactly */
function mayBeBetween(
	{ start, end, recurrence }: ZonedEvent,
	rangeStart: Temporal.ZonedDateTime,
	rangeEnd: Temporal.ZonedDateTime
): boolean {
	return start.epochMilliseconds < rangeEnd.epochMilliseconds && (!!recurrence || end.epochMilliseconds >= rangeStart.epochMilliseconds);
}

/** Events in shown calendars from `start` up to but not including `end`, by when they start */
export function occurrencesBetween(start: Temporal.PlainDate, end: Temporal.PlainDate): Occurrence[] {
	const rangeStart = start.toZonedDateTime(store.timeZone);
	const rangeEnd = end.toZonedDateTime(store.timeZone);
	return events
		.filter(event => !hiddenCalendars.has(event.calId) && mayBeBetween(event, rangeStart, rangeEnd))
		.flatMap(event => occurrencesOf(event, rangeStart, rangeEnd))
		.sort(
			({ event: first }, { event: second }) =>
				first.start.epochMilliseconds - second.start.epochMilliseconds || second.end.epochMilliseconds - first.end.epochMilliseconds
		);
}

/** The color a calendar has, or one made from its name */
export function calendarColor(calendar: Pick<Calendar, 'color' | 'name'>): string {
	return calendar.color || encodeColor(colorHashHex(calendar.name || 'calendar'), true);
}

export function eventColor(event: Pick<ZonedEvent, 'color' | 'calendar'>): string {
	return event.color || (event.calendar ? calendarColor(event.calendar) : encodeColor('808080', true));
}

/** What the user can do with a calendar */
export function permissionsFor(calendar: Calendar): { edit: boolean; manage: boolean } {
	return calendarPermissions(calendar, user);
}

export function calendarPermissions(calendar: Calendar, user: CurrentUser): { edit: boolean; manage: boolean } {
	if (calendar.userId == user.id) return { edit: true, manage: true };
	try {
		const { perms } = getCalPermissionsInfo({ ...calendar, acl: calendar.acl ?? [] }, user);
		return { edit: !!perms.edit, manage: !!perms.manage };
	} catch {
		return { edit: false, manage: false };
	}
}

export function defaultCalendar(): Calendar | undefined {
	return (
		store.calendars.find(calendar => calendar.userId == user.id && calendar.isDefault) ??
		store.calendars.find(calendar => permissionsFor(calendar).edit)
	);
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

/** What to send to the server to save an event as it is */
export function initOf(event: ZonedEvent): EventInit {
	const { calendar, id, created, ...init } = event;
	return toEventInit(init);
}

/** Stops a recurring event from happening at one of its times, which is identified by `occurrenceKey`. */
export async function excludeOccurrence(sync: SyncStore, source: ZonedEvent, key: string): Promise<void> {
	if (source.recurrenceExcludes?.includes(key)) return;
	await saveEvent(sync, { ...initOf(source), recurrenceExcludes: [...(source.recurrenceExcludes ?? []), key] }, source.id);
}

/** Replaces one time a recurring event happens with an event of its own. */
export async function replaceOccurrence(sync: SyncStore, source: ZonedEvent, key: string, init: EventInitProp): Promise<Event> {
	const replacement = { ...init, recurrence: null, recurrenceExcludes: [], recurrenceId: source.id };
	const saved = await saveEvent(sync, toEventInit(replacement));
	await excludeOccurrence(sync, source, key);
	return saved;
}

export async function saveCalendar(sync: SyncStore, init: CalendarInit, existing?: Calendar): Promise<Calendar> {
	const saved = await sync.write(() =>
		existing ? fetchAPI('PATCH', 'calendars/:id', init, existing.id) : fetchAPI('PUT', 'users/:id/calendars', init, user.id)
	);
	const calendar = { ...saved, acl: existing?.acl ?? [] };
	sync.put('calendars', calendar);
	return calendar;
}

export async function makeDefault(sync: SyncStore, calendar: Calendar): Promise<void> {
	const { name, color } = calendar;
	await saveCalendar(sync, { name, color, isDefault: true }, calendar);
	const others = store.calendars.filter(other => other.id != calendar.id && other.userId == calendar.userId && other.isDefault);
	if (others.length) sync.put('calendars', ...others.map(other => ({ ...$state.snapshot(other), isDefault: false }) as Calendar));
}

export async function deleteCalendar(sync: SyncStore, id: string): Promise<void> {
	await sync.write(() => fetchAPI('DELETE', 'calendars/:id', {}, id));
	const contained = sync.get('events').filter(event => event.calId == id);
	sync.remove(id, ...contained.map(event => event.id));
	setHidden(id, false);
}
