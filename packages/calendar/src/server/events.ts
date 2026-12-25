import { database, type Schema } from '@axium/server/database';
import type { FromFile as FromSchemaFile } from '@axium/server/db/schema';
import { withError } from '@axium/server/requests';
import type { AliasedRawBuilder, ExpressionBuilder, Transaction } from 'kysely';
import { jsonObjectFrom } from 'kysely/helpers/postgres';
import type { Omit } from 'utilium';
import type schema from '../../db.json';
import type { Calendar, Event } from '../common.js';
import { canSeeEvent, parseReminders, withAttendees, withReminders, type Accessor } from './access.js';

declare module '@axium/server/database' {
	export interface Schema extends FromSchemaFile<typeof schema> {}
}

export function withEncoded<T>(value: Omit<T, 'color'> & { color?: number | null }): T {
	return (
		value.color === undefined || value.color === null
			? value
			: Object.assign(value, { color: value.color.toString(16).padStart(8, '0') })
	) as T;
}

export function withDecoded<T>(value: T & { color?: string | null }): Omit<T, 'color'> & { color?: number | null } {
	return (value.color === undefined || value.color === null ? value : Object.assign(value, { color: parseInt(value.color, 16) })) as any;
}

function withCalendar(eb: ExpressionBuilder<Schema, 'events'>): AliasedRawBuilder<Calendar, 'calendar'> {
	return jsonObjectFrom(eb.selectFrom('calendars').selectAll().whereRef('id', '=', 'events.calId'))
		.$castTo<Calendar>() // json dates
		.as('calendar');
}

/** The events a user can see */
export function selectEvents(user: Accessor) {
	return database
		.selectFrom('events')
		.selectAll('events')
		.select(withAttendees)
		.select(withReminders(user))
		.select(withCalendar)
		.where(canSeeEvent(user));
}

/** An event from the database as it is given to clients */
export function toEvent<T>(row: { color?: number | null; reminders?: string[] | null }): T {
	return withEncoded<T>(parseReminders(row) as any);
}

export async function findEvent(id: string, user: Accessor): Promise<Event & { calendar: Calendar }> {
	return toEvent(
		await selectEvents(user).where('events.id', '=', id).executeTakeFirstOrThrow().catch(withError('Event does not exist', 404))
	);
}

/** Sends an event to devices again after something about it that is kept elsewhere changed */
export async function touchEvent(tx: Transaction<Schema>, id: string): Promise<void> {
	await tx
		.updateTable('events')
		.set(eb => ({ created: eb.ref('created') }))
		.where('id', '=', id)
		.execute();
}
