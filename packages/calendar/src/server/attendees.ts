import type { UserInternal } from '@axium/core';
import type { Schema } from '@axium/server/database';
import type { Transaction } from 'kysely';
import { Attendee, type AttendeeInit } from '../common.js';

/**
 * Changes who is invited to an event.
 * Other users' answers are kept, since only they can change them. Whoever invites people is the organizer unless there already is one.
 * @param known Attendees of the recurring event this replaces an occurrence of, whose answers are used for new attendees
 */
export async function saveAttendees(
	tx: Transaction<Schema>,
	eventId: string,
	inits: AttendeeInit[],
	user: Pick<UserInternal, 'id' | 'name' | 'email'>,
	known: Attendee[] = []
): Promise<void> {
	const current = Attendee.array().parse(await tx.selectFrom('attendees').selectAll().where('eventId', '=', eventId).execute());
	const existing = new Map([...known, ...current].map(attendee => [attendee.email, attendee]));

	const isSelf = ({ email, userId }: AttendeeInit) => (userId ? userId == user.id : email.toLowerCase() == user.email?.toLowerCase());

	const self: AttendeeInit | undefined = user.email ? { email: user.email, name: user.name, userId: user.id } : undefined;
	const organizer = current.find(attendee => attendee.isOrganizer) ?? inits.find(init => init.isOrganizer) ?? inits.find(isSelf) ?? self;

	const wanted = new Map(inits.map(init => [init.email, init]));
	if (wanted.size && organizer && !wanted.has(organizer.email)) wanted.set(organizer.email, organizer);
	if (wanted.size == 1 && organizer && isSelf(organizer)) wanted.delete(organizer.email);

	const emails = [...wanted.keys()];
	await tx
		.deleteFrom('attendees')
		.where('eventId', '=', eventId)
		.$if(!!emails.length, query => query.where('email', 'not in', emails))
		.execute();
	if (!wanted.size) return;

	const rows = [...wanted.values()].map(init => {
		const { email, name } = init;
		const previous = existing.get(email);
		const userId = isSelf(init) ? user.id : (init.userId ?? previous?.userId);
		const isOrganizer = email == organizer?.email;
		const answer = !userId || userId == user.id ? init.status : undefined;
		return {
			eventId,
			email,
			name,
			userId,
			isOrganizer,
			status: answer ?? previous?.status ?? (isOrganizer ? 'accepted' : 'needs-action'),
		};
	});

	await tx
		.insertInto('attendees')
		.values(rows)
		.onConflict(conflict =>
			conflict.columns(['eventId', 'email']).doUpdateSet(eb => ({
				name: eb.ref('excluded.name'),
				userId: eb.ref('excluded.userId'),
				isOrganizer: eb.ref('excluded.isOrganizer'),
				status: eb.ref('excluded.status'),
			}))
		)
		.execute();
}
