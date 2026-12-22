import { EventFilter, firstDayOfWeek, getSpanFilter } from '@axium/calendar/common';
import { currentSession } from '@axium/client/user';
import type { Session, User } from '@axium/core';
import { redirect } from '@sveltejs/kit';
import { prettifyError } from 'zod';

export const ssr = false;

export async function load({ parent, url }) {
	let { session }: { session?: (Session & { user: User }) | null } = await parent();

	session ||= await currentSession();
	if (!session) redirect(307, '/login?after=/calendar');

	const firstDay = firstDayOfWeek();
	const filter: EventFilter = getSpanFilter('week', Temporal.Now.zonedDateTimeISO(), firstDay);
	try {
		const parsed = EventFilter.partial().parse(Object.fromEntries(url.searchParams));
		Object.assign(filter, parsed);
	} catch (e: any) {
		throw prettifyError(e);
	}

	const linkedTime = Number(url.searchParams.get('at'));
	if (linkedTime) filter.start = Temporal.Instant.fromEpochMilliseconds(linkedTime);

	return { session, filter, firstDay, linkedEvent: url.searchParams.get('event') };
}
