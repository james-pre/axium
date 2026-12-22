import type { UserInternal } from '@axium/core';
import { userHasAccess } from '@axium/server/acl';
import { database, type Schema } from '@axium/server/database';
import type { AliasedRawBuilder, Expression, ExpressionBuilder, SqlBool } from 'kysely';
import { jsonArrayFrom } from 'kysely/helpers/postgres';
import type { Attendee, AttendeeStatus, Reminders } from '../common.js';

export type Accessor = Pick<UserInternal, 'id' | 'roles' | 'tags'>;

/** Matches events in calendars a user has access to, and ones they are invited to */
export function canSeeEvent(user: Accessor) {
	return (eb: ExpressionBuilder<Schema, 'events'>): Expression<SqlBool> =>
		eb.or([
			eb('events.calId', 'in', database.selectFrom('calendars').select('id').where(userHasAccess('calendars', user))),
			eb('events.id', 'in', database.selectFrom('attendees').select('eventId').where('userId', '=', user.id)),
		]);
}

/** Who is invited, starting with the organizer */
export function withAttendees(eb: ExpressionBuilder<Schema, 'events'>): AliasedRawBuilder<Attendee[], 'attendees'> {
	return jsonArrayFrom(
		eb
			.selectFrom('attendees')
			.selectAll()
			.whereRef('eventId', '=', 'events.id')
			.orderBy('isOrganizer', 'desc')
			.orderBy('email')
			.$narrowType<{ status: AttendeeStatus }>()
	).as('attendees');
}

/** The user's own reminders */
export function withReminders({ id }: Pick<UserInternal, 'id'>) {
	return (eb: ExpressionBuilder<Schema, 'events'>) =>
		eb
			.selectFrom('event_reminders')
			.select('event_reminders.reminders')
			.whereRef('event_reminders.eventId', '=', 'events.id')
			.where('event_reminders.userId', '=', id)
			.as('reminders');
}

/** Reads the times from {@link withReminders} */
export function parseReminders<T extends { reminders?: string[] | null }>(row: T): Omit<T, 'reminders'> & { reminders?: Reminders | null } {
	return { ...row, reminders: row.reminders?.map(reminder => Temporal.Duration.from(reminder)) ?? null };
}
