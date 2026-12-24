import { $API } from '@axium/core';
import type { AsyncResult } from '@axium/core/api';
import { from as aclFrom, userHasAccess } from '@axium/server/acl';
import { authRequestForItem, checkAuthForUser, requireSession } from '@axium/server/auth';
import { database, type Schema } from '@axium/server/database';
import type { FromFile as FromSchemaFile } from '@axium/server/db/schema';
import { parseBody, parseSearch, withError } from '@axium/server/requests';
import { addRoute } from '@axium/server/routes';
import { addObjectType as addSyncObjectType } from '@axium/server/sync';
import { sql, type AliasedRawBuilder, type ExpressionBuilder, type Transaction } from 'kysely';
import { jsonObjectFrom } from 'kysely/helpers/postgres';
import type { Omit } from 'utilium';
import * as z from 'zod';
import type schema from '../../db.json';
import type { Attendee, Calendar, Event, Reminders } from '../common.js';
import { CalendarInit, EventFilter, EventInit } from '../common.js';
import { canSeeEvent, parseReminders, withAttendees, withReminders, type Accessor } from './access.js';
import { saveAttendees } from './attendees.js';
import { eventAnswered, eventDeleted, eventSaved } from './notifications.js';
import { rescheduleReminders } from './reminders.js';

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
	access: canSeeEvent,
	queryAdditions: (qb, user) => qb.select(withAttendees).select(withReminders(user)),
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
		const init = await parseBody(request, $API['users/:id/calendars'].PUT[0]);

		await checkAuthForUser(request, userId);

		const created =
			init.id &&
			(await database.selectFrom('calendars').selectAll().where('id', '=', init.id).where('userId', '=', userId).executeTakeFirst());
		if (created) return withEncoded(created);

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

function withCalendar(eb: ExpressionBuilder<Schema, 'events'>): AliasedRawBuilder<Calendar, 'calendar'> {
	return jsonObjectFrom(eb.selectFrom('calendars').selectAll().whereRef('id', '=', 'events.calId'))
		.$castTo<Calendar>() // json dates
		.as('calendar');
}

function selectEvent(id: string, user: Accessor) {
	return database
		.selectFrom('events')
		.selectAll()
		.select(withAttendees)
		.select(withReminders(user))
		.select(withCalendar)
		.where('events.id', '=', id)
		.where(canSeeEvent(user));
}

async function findEvent(id: string, user: Accessor): Promise<Event & { calendar: Calendar }> {
	const event = await selectEvent(id, user).executeTakeFirstOrThrow().catch(withError('Event does not exist', 404));
	return withEncoded(parseReminders(event));
}

/** Everyone who may be reminded of an event */
async function remindedUsers(eventId: string, ownerId: string, attendees: Attendee[]): Promise<(string | null | undefined)[]> {
	const reminded = await database.selectFrom('event_reminders').select('userId').where('eventId', '=', eventId).execute();
	return [ownerId, ...attendees.map(({ userId }) => userId), ...reminded.map(({ userId }) => userId)];
}

/** Changes a user's own reminders for an event, going back to the ones from their preferences with `null` */
async function saveReminders(tx: Transaction<Schema>, eventId: string, userId: string, wanted: Reminders | null): Promise<void> {
	if (!wanted) {
		await tx.deleteFrom('event_reminders').where('eventId', '=', eventId).where('userId', '=', userId).execute();
		return;
	}
	const reminders = wanted.map(String);
	await tx
		.insertInto('event_reminders')
		.values({ eventId, userId, reminders })
		.onConflict(conflict => conflict.columns(['eventId', 'userId']).doUpdateSet({ reminders }))
		.execute();
}

/** Sends an event to devices again after something about it that is kept elsewhere changed */
async function touchEvent(tx: Transaction<Schema>, id: string): Promise<void> {
	await tx
		.updateTable('events')
		.set(eb => ({ created: eb.ref('created') }))
		.where('id', '=', id)
		.execute();
}

addRoute({
	path: '/api/calendars/:id/events',
	params: { id: z.uuid() },
	async GET(request: Request, { id }): AsyncResult<'GET', 'calendars/:id/events'> {
		const filter = parseSearch(request, EventFilter);

		const { item: calendar, session } = await authRequestForItem(request, 'calendars', id, { read: true });

		const events: Event[] = await database
			.selectFrom('events')
			.selectAll()
			.select(withAttendees)
			.$if(!!session, qb => qb.select(withReminders({ id: session!.userId })))
			.where('calId', '=', id)
			.where(eb =>
				eb.or([
					sql<boolean>`(${sql.ref('start')}, ${sql.ref('end')}) OVERLAPS (${sql.val(new Date(filter.start.epochMilliseconds))}, ${sql.val(new Date(filter.end.epochMilliseconds))})`,
					eb.and([eb('recurrence', 'is not', null), eb('recurrence', '!=', '')]), // @todo try to figure out a way to only select events we know recur during the filter
				])
			)
			.limit(1000)
			.execute()
			.then(result => result.map<Event>(event => withEncoded(parseReminders(event))))
			.catch(withError('Could not get events'));

		for (const event of events) event.calendar = withEncoded(calendar);

		return events;
	},
	async PUT(request: Request, { id }): AsyncResult<'PUT', 'calendars/:id/events'> {
		const body = await parseBody(request, $API['calendars/:id/events'].PUT[0]);
		const { attendees = [], sendEmails, recurrenceUpdateAll, reminders, ...init } = body;

		const { item: calendar } = await authRequestForItem(request, 'calendars', id, { edit: true });
		const { user } = await requireSession(request);

		const existing =
			init.id &&
			(await database.selectFrom('events').select('id').where('id', '=', init.id).where('calId', '=', id).executeTakeFirst());
		if (existing) return await findEvent(existing.id, user);

		const replaced = init.recurrenceId ? await findEvent(init.recurrenceId, user) : undefined;

		const eventId = await database
			.transaction()
			.execute(async tx => {
				const { id: eventId } = await tx
					.insertInto('events')
					.values({ ...withDecoded(init), calId: id })
					.returning('id')
					.executeTakeFirstOrThrow();
				await saveAttendees(tx, eventId, attendees, user, replaced?.attendees);
				if (reminders) await saveReminders(tx, eventId, user.id, reminders);
				return eventId;
			})
			.catch(withError('Could not create event'));

		const event = await findEvent(eventId, user);
		await rescheduleReminders(await remindedUsers(eventId, calendar.userId, event.attendees));
		await eventSaved(event, replaced, user);
		return event;
	},
});

addRoute({
	path: '/api/events/:id',
	params: { id: z.uuid() },
	async GET(request: Request, { id }): AsyncResult<'GET', 'events/:id'> {
		const { user } = await requireSession(request);
		return await findEvent(id, user);
	},
	async PATCH(request: Request, { id }): AsyncResult<'PATCH', 'events/:id'> {
		const { attendees = [], sendEmails, recurrenceUpdateAll, reminders, ...init } = await parseBody(request, EventInit);

		const { user } = await requireSession(request);
		const previous = await findEvent(id, user);
		const { calId } = previous;

		await authRequestForItem(request, 'calendars', calId, { edit: true });
		if (calId != init.calId) await authRequestForItem(request, 'calendars', init.calId, { edit: true });

		await database
			.transaction()
			.execute(async tx => {
				await tx.updateTable('events').set(withDecoded(init)).where('id', '=', id).execute();
				if (calId != init.calId) await tx.updateTable('events').set({ calId: init.calId }).where('recurrenceId', '=', id).execute();
				await saveAttendees(tx, id, attendees, user);
				if (reminders !== undefined) await saveReminders(tx, id, user.id, reminders);
			})
			.catch(withError('Could not update event'));

		const event = await findEvent(id, user);
		const reminded = await remindedUsers(id, event.calendar.userId, [...previous.attendees, ...event.attendees]);
		await rescheduleReminders([...reminded, previous.calendar.userId]);
		await eventSaved(event, previous, user);
		return event;
	},
	async DELETE(request: Request, { id }): AsyncResult<'DELETE', 'events/:id'> {
		const { user } = await requireSession(request);
		const event = await findEvent(id, user);

		await authRequestForItem(request, 'calendars', event.calId, { manage: true });

		await database.deleteFrom('events').where('id', '=', id).executeTakeFirstOrThrow().catch(withError('Could not delete event'));

		await eventDeleted(event, user);
		return event;
	},
});

addRoute({
	path: '/api/events/:id/answer',
	params: { id: z.uuid() },
	async PUT(request: Request, { id }): AsyncResult<'PUT', 'events/:id/answer'> {
		const { status } = await parseBody(request, $API['events/:id/answer'].PUT[0]);
		const { user } = await requireSession(request);

		await database
			.transaction()
			.execute(async tx => {
				await tx
					.updateTable('attendees')
					.set({ status })
					.where('eventId', '=', id)
					.where('userId', '=', user.id)
					.returning('email')
					.executeTakeFirstOrThrow();
				await touchEvent(tx, id);
			})
			.catch(withError('You are not invited to this event', 404));

		const event = await findEvent(id, user);
		await rescheduleReminders([user.id]);
		await eventAnswered(event, event.calendar.userId, status, user);
		return event;
	},
});

addRoute({
	path: '/api/events/:id/reminders',
	params: { id: z.uuid() },
	async PUT(request: Request, { id }): AsyncResult<'PUT', 'events/:id/reminders'> {
		const { reminders } = await parseBody(request, $API['events/:id/reminders'].PUT[0]);
		const { user } = await requireSession(request);
		await findEvent(id, user);

		await database
			.transaction()
			.execute(async tx => {
				await saveReminders(tx, id, user.id, reminders);
				await touchEvent(tx, id);
			})
			.catch(withError('Could not change reminders'));

		await rescheduleReminders([user.id]);
		return await findEvent(id, user);
	},
});
