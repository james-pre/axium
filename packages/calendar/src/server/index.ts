import type { AsyncResult } from '@axium/core/api';
import { from as aclFrom, userHasAccess } from '@axium/server/acl';
import { authRequestForItem, checkAuthForUser, requireSession } from '@axium/server/auth';
import { database, type Schema } from '@axium/server/database';
import type { FromFile as FromSchemaFile } from '@axium/server/db/schema';
import { error, parseBody, parseSearch, withError } from '@axium/server/requests';
import { addRoute } from '@axium/server/routes';
import { addObjectType as addSyncObjectType } from '@axium/server/sync';
import { sql, type AliasedRawBuilder, type ExpressionBuilder } from 'kysely';
import { jsonArrayFrom, jsonObjectFrom } from 'kysely/helpers/postgres';
import type { Omit } from 'utilium';
import * as z from 'zod';
import type schema from '../../db.json';
import type { AttendeeStatus, Calendar, Event } from '../common.js';
import { Attendee, CalendarInit, EventFilter, EventInit } from '../common.js';

declare module '@axium/server/database' {
	export interface Schema extends FromSchemaFile<typeof schema> {}
}

function withEncoded<T>(value: Omit<T, 'color'> & { color?: number | null }): T {
	return (
		value.color === undefined || value.color === null
			? value
			: Object.assign(value, { color: value.color.toString(16).padStart(8, '0') })
	) as T;
}

function withDecoded<T>(value: T & { color?: string | null }): Omit<T, 'color'> & { color?: number | null } {
	return (value.color === undefined || value.color === null ? value : Object.assign(value, { color: parseInt(value.color, 16) })) as any;
}

addSyncObjectType('calendars', {
	parse: withEncoded,
});

addSyncObjectType('events', {
	parse: withEncoded,
	access: user => eb => eb('calId', 'in', database.selectFrom('calendars').select('id').where(userHasAccess('calendars', user))),
	queryAdditions: qb => qb.select(withAttendees),
});

addRoute({
	path: '/api/users/:id/calendars',
	params: { id: z.uuid() },
	async GET(request: Request, { id: userId }): AsyncResult<'GET', 'users/:id/calendars'> {
		const { user } = await checkAuthForUser(request, userId);

		const result = await database
			.selectFrom('calendars')
			.selectAll()
			.select(aclFrom('calendars'))
			.where(userHasAccess('calendars', user))
			.execute()
			.catch(withError('Could not get calendars'));

		return result.map(c => withEncoded(c));
	},
	async PUT(request: Request, { id: userId }): AsyncResult<'PUT', 'users/:id/calendars'> {
		const init = await parseBody(request, CalendarInit);

		await checkAuthForUser(request, userId);

		// A user's first calendar becomes their default so a default always exists.
		const existing = await database
			.selectFrom('calendars')
			.select('id')
			.where('userId', '=', userId)
			.limit(1)
			.executeTakeFirst()
			.catch(withError('Could not create calendar'));

		return withEncoded(
			await database
				.insertInto('calendars')
				.values({ ...withDecoded(init), userId, isDefault: !existing })
				.returningAll()
				.executeTakeFirstOrThrow()
				.catch(withError('Could not create calendar'))
		);
	},
});

addRoute({
	path: '/api/calendars/:id',
	params: { id: z.uuid() },
	async GET(request: Request, { id }): AsyncResult<'GET', 'calendars/:id'> {
		const { item } = await authRequestForItem(request, 'calendars', id, { read: true });
		return withEncoded(item);
	},
	async PATCH(request: Request, { id }): AsyncResult<'PATCH', 'calendars/:id'> {
		const body = await parseBody(request, CalendarInit);

		const { item } = await authRequestForItem(request, 'calendars', id, { edit: true });

		if (!body.isDefault) {
			return withEncoded(
				await database
					.updateTable('calendars')
					.set(withDecoded(body))
					.where('id', '=', id)
					.returningAll()
					.executeTakeFirstOrThrow()
					.catch(withError('Could not update calendar'))
			);
		}

		const tx = await database.startTransaction().execute();
		try {
			// A calendar being made default must be the only default for its owner, so clear the others first.
			await tx
				.updateTable('calendars')
				.set({ isDefault: false })
				.where('userId', '=', item.userId)
				.where('isDefault', '=', true)
				.execute();

			const calendar = await tx
				.updateTable('calendars')
				.set(withDecoded(body))
				.where('id', '=', id)
				.returningAll()
				.executeTakeFirstOrThrow();

			await tx.commit().execute();
			return withEncoded(calendar);
		} catch (e: any) {
			await tx.rollback().execute();
			throw withError('Could not update calendar')(e);
		}
	},
	async DELETE(request: Request, { id }): AsyncResult<'DELETE', 'calendars/:id'> {
		await authRequestForItem(request, 'calendars', id, { manage: true });

		return withEncoded(
			await database
				.deleteFrom('calendars')
				.where('id', '=', id)
				.returningAll()
				.executeTakeFirstOrThrow()
				.catch(withError('Could not delete calendar'))
		);
	},
});

function withAttendees(eb: ExpressionBuilder<Schema, 'events'>): AliasedRawBuilder<Attendee[], 'attendees'> {
	return jsonArrayFrom(
		eb.selectFrom('attendees').selectAll().whereRef('eventId', '=', 'events.id').$narrowType<{ status: AttendeeStatus }>()
	).as('attendees');
}

function withCalendar(eb: ExpressionBuilder<Schema, 'events'>): AliasedRawBuilder<Calendar, 'calendar'> {
	return jsonObjectFrom(eb.selectFrom('calendars').selectAll().whereRef('id', '=', 'events.calId'))
		.$castTo<Calendar>() // json dates
		.as('calendar');
}

addRoute({
	path: '/api/calendars/:id/events',
	params: { id: z.uuid() },
	async GET(request: Request, { id }): AsyncResult<'GET', 'calendars/:id/events'> {
		const filter = parseSearch(request, EventFilter);

		const { item: calendar } = await authRequestForItem(request, 'calendars', id, { read: true });

		const events: Event[] = await database
			.selectFrom('events')
			.selectAll()
			.select(withAttendees)
			.where('calId', '=', id)
			.where(eb =>
				eb.or([
					sql<boolean>`(${sql.ref('start')}, ${sql.ref('end')}) OVERLAPS (${sql.val(new Date(filter.start.epochMilliseconds))}, ${sql.val(new Date(filter.end.epochMilliseconds))})`,
					eb.and([eb('recurrence', 'is not', null), eb('recurrence', '!=', '')]), // @todo try to figure out a way to only select events we know recur during the filter
				])
			)
			.limit(1000)
			.execute()
			.then(result => result.map<Event>(withEncoded))
			.catch(withError('Could not get events'));

		for (const event of events) event.calendar = withEncoded(calendar);

		return events;
	},
	async PUT(request: Request, { id }): AsyncResult<'PUT', 'calendars/:id/events'> {
		const { attendees: attendeesInit = [], sendEmails, recurrenceUpdateAll, ...init } = await parseBody(request, EventInit);

		const { item: calendar } = await authRequestForItem(request, 'calendars', id, { edit: true });

		const tx = await database.startTransaction().execute();
		try {
			const event = await tx
				.insertInto('events')
				.values({ ...withDecoded(init), calId: id })
				.returningAll()
				.executeTakeFirstOrThrow()
				.catch(withError('Could not create event'));

			const attendees = Attendee.array().parse(
				attendeesInit.length
					? await tx
							.insertInto('attendees')
							.values(attendeesInit.map(a => ({ ...a, eventId: event.id })))
							.returningAll()
							.execute()
					: []
			);

			await tx.commit().execute();
			return Object.assign(event, {
				attendees,
				calendar: withEncoded(calendar),
				color: event.color?.toString(16)?.padStart(8, '0'),
			});
		} catch (e) {
			await tx.rollback().execute();
			throw e;
		}
	},
});

addRoute({
	path: '/api/events/:id',
	params: { id: z.uuid() },
	async GET(request: Request, { id }): AsyncResult<'GET', 'events/:id'> {
		const { userId } = await requireSession(request);

		const event = await database
			.selectFrom('events')
			.selectAll()
			.select(withAttendees)
			.select(withCalendar)
			.where('id', '=', id)
			.executeTakeFirstOrThrow()
			.catch(withError('Event does not exist', 404));

		if (event.calendar.userId != userId && event.attendees.every(a => a.userId != userId))
			error(403, 'You do not have access to this event');

		return withEncoded(event);
	},
	async PATCH(request: Request, { id }): AsyncResult<'PATCH', 'events/:id'> {
		const { attendees: attendeesInit = [], sendEmails, recurrenceUpdateAll, ...init } = await parseBody(request, EventInit);

		const { calId } = await database
			.selectFrom('events')
			.select('calId')
			.where('id', '=', id)
			.executeTakeFirstOrThrow()
			.catch(withError('Event does not exist', 404));

		await authRequestForItem(request, 'calendars', calId, { edit: true });
		if (calId != init.calId) await authRequestForItem(request, 'calendars', init.calId, { edit: true });

		const tx = await database.startTransaction().execute();

		try {
			const event = await tx
				.updateTable('events')
				.set(withDecoded(init))
				.where('id', '=', id)
				.returningAll()
				.returning(withAttendees)
				.returning(withCalendar)
				.executeTakeFirstOrThrow()
				.catch(withError('Could not update event'));

			if (calId != init.calId) {
				await tx
					.updateTable('events')
					.set({ calId: init.calId })
					.where('recurrenceId', '=', id)
					.execute()
					.catch(withError('Failed to update calendar for dependent events'));
			}

			const emails = attendeesInit.map(attendee => attendee.email);

			await tx
				.deleteFrom('attendees')
				.where('eventId', '=', id)
				.$if(!!emails.length, qb => qb.where('email', 'not in', emails))
				.execute()
				.catch(withError('Could not remove attendees'));

			if (attendeesInit.length) {
				await tx
					.insertInto('attendees')
					.values(attendeesInit.map(({ email, userId, name }) => ({ email, userId, name, eventId: id })))
					.onConflict(conflict =>
						conflict
							.columns(['eventId', 'email'])
							.doUpdateSet(eb => ({ name: eb.ref('excluded.name'), userId: eb.ref('excluded.userId') }))
					)
					.execute()
					.catch(withError('Could not update attendees'));
			}

			event.attendees = Attendee.array().parse(await tx.selectFrom('attendees').selectAll().where('eventId', '=', id).execute());

			await tx.commit().execute();
			return withEncoded(event);
		} catch (e) {
			await tx.rollback().execute();
			throw e;
		}
	},
	async DELETE(request: Request, { id }): AsyncResult<'DELETE', 'events/:id'> {
		const { calId } = await database
			.selectFrom('events')
			.select('calId')
			.where('id', '=', id)
			.executeTakeFirstOrThrow()
			.catch(withError('Event does not exist', 404));

		await authRequestForItem(request, 'calendars', calId, { manage: true });

		const tx = await database.startTransaction().execute();

		try {
			const event = await tx
				.deleteFrom('events')
				.returningAll()
				.returning(withAttendees)
				.returning(withCalendar)
				.where('id', '=', id)
				.executeTakeFirstOrThrow();

			await tx.commit().execute();
			return withEncoded(event);
		} catch (e) {
			await tx.rollback().execute();
			throw e;
		}
	},
});
