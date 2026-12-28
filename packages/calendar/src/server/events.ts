import { StoredColor } from '@axium/core/color';
import { database, type Schema } from '@axium/server/database';
import { bindColumns, type WithColumns } from '@axium/server/db/columns';
import type { FromFile as FromSchemaFile } from '@axium/server/db/schema';
import { withError } from '@axium/server/requests';
import * as zt from '@james-pre/zod-temporal';
import type { AliasedRawBuilder, ExpressionBuilder, Transaction } from 'kysely';
import { jsonObjectFrom } from 'kysely/helpers/postgres';
import * as z from 'zod';
import type schema from '../../db.json';
import { AttendeeStatus, type Calendar, type Event } from '../common.js';
import { canSeeEvent, withAttendees, withReminders, type Accessor } from './access.js';

const columns = {
	calendars: { color: StoredColor },
	events: { color: StoredColor },
	attendees: { status: AttendeeStatus },
	event_reminders: {
		reminders: z.codec(z.string().array(), zt.duration().array(), {
			decode: reminders => reminders,
			encode: reminders => reminders.map(String),
		}),
	},
};

bindColumns(columns);

declare module '@axium/server/database' {
	export interface Schema extends WithColumns<FromSchemaFile<typeof schema>, typeof columns> {}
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

export async function findEvent(id: string, user: Accessor): Promise<Event & { calendar: Calendar }> {
	return await selectEvents(user).where('events.id', '=', id).executeTakeFirstOrThrow().catch(withError('Event does not exist', 404));
}

/** Sends an event to devices again after something about it that is kept elsewhere changed */
export async function touchEvent(tx: Transaction<Schema>, id: string): Promise<void> {
	await tx
		.updateTable('events')
		.set(eb => ({ created: eb.ref('created') }))
		.where('id', '=', id)
		.execute();
}
