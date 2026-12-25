import { fetchAPI } from '@axium/client/requests';
import type { Attendee, AttendeeInit } from '../common.js';

/** The address that invitations are sent from, or `null` if the server can't send them by email */
export async function getEmailAddress(userId: string): Promise<string | null> {
	const { address } = await fetchAPI('GET', 'users/:id/calendars/email', {}, userId);
	return address;
}

/** Whether there are attendees who can only be invited by email and weren't yet */
export function needsEmail(attendees: (AttendeeInit & Partial<Pick<Attendee, 'invitedFrom'>>)[]): boolean {
	return attendees.some(({ userId, isOrganizer, invitedFrom }) => !userId && !isOrganizer && !invitedFrom);
}
