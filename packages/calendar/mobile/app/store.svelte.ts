import { occurrencesOf, type Occurrence } from '@axium/calendar/client/occurrences';
import { getCalPermissionsInfo, toZonedEvent, type Calendar, type ZonedEvent } from '@axium/calendar/common';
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

/** Every event, replaced as a whole whenever one changes */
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

/** Events in shown calendars from `start` up to but not including `end`, by when they start */
export function occurrencesBetween(start: Temporal.PlainDate, end: Temporal.PlainDate): Occurrence[] {
	const rangeStart = start.toZonedDateTime(store.timeZone);
	const rangeEnd = end.toZonedDateTime(store.timeZone);
	return events
		.filter(event => !hiddenCalendars.has(event.calId))
		.filter(({ start }) => start.epochMilliseconds < rangeEnd.epochMilliseconds)
		.filter(({ end, recurrence }) => recurrence || end.epochMilliseconds >= rangeStart.epochMilliseconds)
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
