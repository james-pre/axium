import { text } from '@axium/client';
import { fetchAPI } from '@axium/client/requests';
import { defineChange, type SyncStore } from '@axium/client/sync';
import * as z from 'zod';
import { invitationAnswers, type Invitation } from '../common.js';

export type InvitationAnswer = (typeof invitationAnswers)[number];

/** The event a message is about, which is only known on servers with calendars */
export async function getInvitation(emailId: string): Promise<Invitation | null> {
	try {
		const { invitation } = await fetchAPI('GET', 'email/:id/invitation', {}, emailId);
		return invitation;
	} catch (error: any) {
		if (error?.status == 404) return null;
		throw error;
	}
}

/** When an event happens, in the time zone of this device */
export function invitationTime({ start, end, isAllDay }: Invitation): string {
	if (!isAllDay) return new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeStyle: 'short' }).formatRange(start, end);

	// All-day events are stored as midnight in some time zone
	const dayOf = (time: Date, hours: number) =>
		new Date(time.toTemporalInstant().toZonedDateTimeISO(Temporal.Now.timeZoneId()).add({ hours }).startOfDay().epochMilliseconds);
	const first = dayOf(start, 12);
	const last = dayOf(end, -12);
	return new Intl.DateTimeFormat(undefined, { dateStyle: 'full' }).formatRange(first, last < first ? first : last);
}

/** Who is invited, with their answers */
export function invitationPeople({ attendees, organizer }: Invitation): { name: string; answer: string }[] {
	return attendees.map(({ name, address, status }) => ({
		name: organizer?.address == address ? text('Invitation.organizer', { name: name || address }) : name || address,
		answer: text(`Invitation.status.${status}`),
	}));
}

const answer = defineChange('email.answer_invitation', {
	input: z.object({ emailId: z.uuid(), status: z.literal(invitationAnswers) }),
	apply() {},
	async send({ emailId, status }) {
		await fetchAPI('PUT', 'email/:id/invitation', { status }, emailId);
		// Clients that save responses need the latest one
		await getInvitation(emailId).catch(() => null);
		return {};
	},
	merge: (previous, next) => (previous.emailId == next.emailId ? next : undefined),
});

/** Answers an invitation now or once there is a connection. */
export async function answerLater(sync: SyncStore, emailId: string, status: InvitationAnswer): Promise<void> {
	await sync.change(answer, { emailId, status });
}

/** The answer to an invitation that the server doesn't have yet */
export function pendingAnswer(sync: SyncStore, emailId: string): InvitationAnswer | undefined {
	return sync.pendingOf(answer).findLast(({ input }) => input.emailId == emailId)?.input.status;
}
