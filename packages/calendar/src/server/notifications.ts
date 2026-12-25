import type { UserInternal } from '@axium/core';
import type { PushNotification } from '@axium/core/notifications';
import { database } from '@axium/server/database';
import { notify } from '@axium/server/notifications';
import { text } from '@james-pre/locales';
import { CalendarPreferences, toZonedEvent, type AttendeeStatus, type Event, type ZonedEvent } from '../common.js';
import { eventURL } from '../reminders.js';

export interface Recipient {
	id: string;
	timeZone: string;
	preferences: CalendarPreferences;
}

export async function recipientsFor(userIds: string[]): Promise<Recipient[]> {
	if (!userIds.length) return [];

	const rows = await database
		.selectFrom('users')
		.leftJoin('app_preferences', join => join.onRef('userId', '=', 'users.id').on('appId', '=', 'calendar'))
		.select(['users.id', 'users.preferences', 'app_preferences.data'])
		.where('users.id', 'in', userIds)
		.execute();

	return rows.map(({ id, preferences, data }) => ({
		id,
		timeZone: preferences?.time_zone ?? 'UTC',
		preferences: CalendarPreferences.parse(data ?? {}),
	}));
}

function formatStart({ start, isAllDay }: ZonedEvent): string {
	return start.toLocaleString(undefined, {
		weekday: 'short',
		month: 'short',
		day: 'numeric',
		...(start.year != Temporal.Now.plainDateISO().year && { year: 'numeric' }),
		...(!isAllDay && { hour: 'numeric', minute: '2-digit' }),
	});
}

/** Notifies users about an event that isn't over, in their own time zones. */
async function notifyAbout(event: Event, userIds: string[], build: (event: ZonedEvent) => Omit<PushNotification, 'tag'>): Promise<void> {
	if (!event.recurrence && event.end.getTime() < Date.now()) return;

	for (const { id, timeZone, preferences } of await recipientsFor(userIds)) {
		if (!preferences.invitations) continue;
		await notify(id, { ...build(toZonedEvent(event, timeZone)), tag: 'calendar.invitation:' + event.id });
	}
}

type Actor = Pick<UserInternal, 'id' | 'name'>;

function invitees({ attendees }: Event, actor: Actor): string[] {
	return attendees.flatMap(({ userId, status }) => (userId && userId != actor.id && status != 'declined' ? [userId] : []));
}

const titleOf = (event: Pick<Event, 'summary'>) => event.summary || text('calendar.mobile.untitled');

function isMoved(event: Event, previous: Event): boolean {
	return (
		event.start.getTime() != previous.start.getTime() ||
		event.end.getTime() != previous.end.getTime() ||
		event.isAllDay != previous.isAllDay ||
		(event.recurrence || null) != (previous.recurrence || null) ||
		(event.location || null) != (previous.location || null)
	);
}

/**
 * Tells people they were invited, or that an event they are invited to has another time or place.
 * @param previous The event before it was changed, or the recurring event it replaces an occurrence of
 */
export async function eventSaved(event: Event, previous: Event | undefined, actor: Actor): Promise<void> {
	const known = new Set(previous ? invitees(previous, actor) : []);
	const invited = invitees(event, actor);
	const describe = (zoned: ZonedEvent) => [formatStart(zoned), zoned.location].filter(Boolean).join('\n');

	await notifyAbout(
		event,
		invited.filter(userId => !known.has(userId)),
		zoned => ({
			title: text('calendar.notification.invited', { name: actor.name, event: titleOf(event) }),
			body: describe(zoned),
			url: eventURL(zoned),
		})
	);

	if (!previous) return;
	if (isMoved(event, previous))
		await notifyAbout(
			event,
			invited.filter(userId => known.has(userId)),
			zoned => ({
				title: text('calendar.notification.changed', { event: titleOf(event) }),
				body: describe(zoned),
				url: eventURL(zoned),
			})
		);

	const remaining = new Set(event.attendees.map(attendee => attendee.userId));
	await eventCanceled(
		event,
		[...known].filter(userId => !remaining.has(userId))
	);
}

/** Tells people an event they were invited to won't happen, or not with them. */
export async function eventCanceled(event: Event, userIds: string[]): Promise<void> {
	await notifyAbout(event, userIds, zoned => ({
		title: text('calendar.notification.canceled', { event: titleOf(event) }),
		body: formatStart(zoned),
		url: '/calendar',
	}));
}

export async function eventDeleted(event: Event, actor: Actor): Promise<void> {
	await eventCanceled(event, invitees(event, actor));
}

/** Tells the organizer how someone answered. */
export async function eventAnswered(event: Event, ownerId: string, status: AttendeeStatus, actor: Actor): Promise<void> {
	if (status == 'needs-action') return;
	const organizer = event.attendees.find(attendee => attendee.isOrganizer);
	const userId = organizer ? organizer.userId : ownerId;
	if (!userId || userId == actor.id) return;

	await notifyAbout(event, [userId], zoned => ({
		title: titleOf(event),
		body: `${text(`calendar.notification.${status}`, { name: actor.name })}\n${formatStart(zoned)}`,
		url: eventURL(zoned),
	}));
}
