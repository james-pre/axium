import { database } from '@axium/server/database';
import * as jobs from '@axium/server/jobs';
import { notify } from '@axium/server/notifications';
import { sql } from 'kysely';
import { toZonedEvent } from '../common.js';
import { reminderNotification, remindersBetween } from '../reminders.js';
import { canSeeEvent, parseReminders, withAttendees, withReminders } from './access.js';
import { recipientsFor } from './notifications.js';

/** The longest wait before looking for reminders again, so changed preferences and time zones are noticed */
const longestWait = Temporal.Duration.from({ minutes: 15 });

/** Reminders that couldn't be sent for longer than this are skipped */
const missedLimit = Temporal.Duration.from({ hours: 12 });

/** Sends a user's reminders that are due, then waits for the next one */
const reminders = jobs.define('calendar.reminders', {
	concurrency: 4,
	async run(_input, { userId, runAt }) {
		if (!userId) return;

		const user = await database.selectFrom('users').select(['id', 'roles', 'tags']).where('id', '=', userId).executeTakeFirst();
		const [recipient] = await recipientsFor([userId]);
		if (!user || !recipient) return;

		const now = Temporal.Now.instant();
		const oldest = now.subtract(missedLimit);
		const from = Temporal.Instant.compare(runAt.toTemporalInstant(), oldest) < 0 ? oldest : runAt.toTemporalInstant();
		const latest = now.add(longestWait);

		const events = await database
			.selectFrom('events')
			.selectAll('events')
			.select(withAttendees)
			.select(withReminders(user))
			.innerJoin('calendars', 'calendars.id', 'events.calId')
			.select('calendars.userId as ownerId')
			.where(canSeeEvent(user))
			.where(eb =>
				eb.or([
					eb('events.recurrence', '!=', ''),
					eb('events.start', '>', new Date(oldest.subtract({ hours: 48 }).epochMilliseconds)),
				])
			)
			.execute();

		const zoned = events.map(({ ownerId, color: _color, ...event }) => ({
			...toZonedEvent(parseReminders(event), recipient.timeZone),
			calendar: { id: event.calId, userId: ownerId, name: '', created: event.created },
		}));

		const upcoming = remindersBetween(zoned, userId, recipient.preferences, from, latest);
		for (const reminder of upcoming) {
			if (Temporal.Instant.compare(reminder.time, now) > 0) return new Date(reminder.time.epochMilliseconds);
			await notify(userId, reminderNotification(reminder));
		}
		return new Date(latest.epochMilliseconds);
	},
});

/** Keeps a reminder job for everyone with calendars or invitations */
jobs.define('calendar.reminders.schedule', {
	every: { hours: 1 },
	async run() {
		const { rows } = await sql<{ userId: string }>`
			SELECT "userId" FROM calendars
			UNION SELECT "userId" FROM acl.calendars WHERE "userId" IS NOT NULL
			UNION SELECT "userId" FROM attendees WHERE "userId" IS NOT NULL
			UNION SELECT "userId" FROM event_reminders
		`.execute(database);
		for (const { userId } of rows) await reminders.enqueue({}, { key: userId, userId });
	},
});

/** Looks for users' next reminders again after an event changes */
export async function rescheduleReminders(userIds: Iterable<string | null | undefined>): Promise<void> {
	for (const userId of new Set(userIds)) if (userId) await reminders.enqueue({}, { key: userId, userId, replace: true });
}
