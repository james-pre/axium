import { occurrencesOf, type Occurrence } from '@axium/calendar/client/occurrences';
import { invitationOf, withInvitations, zonedEvents } from '@axium/calendar/client/sync';
import { CalendarPreferences, getCalPermissionsInfo, type Calendar, type ZonedEvent } from '@axium/calendar/common';
import type { SyncStore } from '@axium/client/sync';
import { colorHashHex, encodeColor } from '@axium/core/color';
import type { AccountInfo } from '@axium/mobile/account';
import { updateSoon } from '@axium/mobile/widgets';
import { ApplicationSettings } from '@nativescript/core';
import { SvelteSet } from 'svelte/reactivity';
import { calendarSync, savedEmailAddress, savedUser, type CurrentUser } from './sync';

/** The user's preferences, which are the defaults until they are known */
export const preferences = $state<{ calendar: CalendarPreferences; isLoaded: boolean }>({
	calendar: CalendarPreferences.parse({}),
	isLoaded: false,
});

export const store = $state<{
	calendars: Calendar[];
	ready: boolean;
	timeZone: string;
	version: number;
	/** Where invitations are sent from, or `null` if the server can't send them. Not set until it is known. */
	emailAddress?: string | null;
}>({
	calendars: [],
	version: 0,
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
	updateSoon();
}

let sync: SyncStore | undefined;

function render(account: AccountInfo): void {
	user = savedUser(account);
	store.emailAddress = savedEmailAddress(account);
	const stored = sync?.get('events') ?? [];
	const calendars = (sync?.get('calendars') ?? []).toSorted(
		(first, second) =>
			+(second.userId == user.id) - +(first.userId == user.id) ||
			+!!second.isDefault - +!!first.isDefault ||
			first.name.localeCompare(second.name)
	);
	store.calendars = withInvitations(calendars, stored);
	events = zonedEvents(stored, store.calendars, store.timeZone);
	store.ready = !!sync?.ready;
	store.version++;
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
	return shownOccurrences(events, start.toZonedDateTime(store.timeZone), end.toZonedDateTime(store.timeZone));
}

export function shownOccurrences(events: ZonedEvent[], rangeStart: Temporal.ZonedDateTime, rangeEnd: Temporal.ZonedDateTime): Occurrence[] {
	return events
		.filter(event => !hiddenCalendars.has(event.calendar!.id))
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

/** How an event stands out when the user hasn't accepted it, as CSS */
export function answerStyle(event: Pick<ZonedEvent, 'attendees'>): string {
	const status = invitationOf(event, user.id)?.status;
	if (status == 'declined') return 'opacity: 0.5; text-decoration: line-through';
	return status == 'needs-action' || status == 'tentative' ? 'opacity: 0.7' : '';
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
