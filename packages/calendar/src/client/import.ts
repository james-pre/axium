import type { SyncStore } from '@axium/client/sync';
import { omit } from 'utilium';
import type { EventInit } from '../common.js';
import { readICS, type ForeignEvent } from '../ics/read.js';
import { excludeOccurrence, saveEvent } from './sync.js';

/** Reads a calendar file, leaving out events the user already has. Canceled events and attendees aren't imported. */
export function readEvents(sync: SyncStore, ics: string): ForeignEvent[] {
	const known = new Set(sync.get('events').flatMap(({ id, uid }) => (uid ? [id, uid] : id)));
	return readICS(ics, Temporal.Now.timeZoneId())
		.events.filter(({ uid, isCanceled }) => !known.has(uid) && !isCanceled)
		.toSorted((first, second) => +!!first.recurrenceKey - +!!second.recurrenceKey);
}

/** What a new event with the details of an imported one is saved with */
export function importedInit(event: ForeignEvent, calendarId: string): EventInit {
	const details = omit(event, 'sequence', 'stamp', 'recurrenceKey', 'isCanceled');
	return { ...details, calId: calendarId, attendees: [], sendEmails: false };
}

/** Adds events from {@link readEvents} to a calendar. */
export async function importEvents(sync: SyncStore, calendarId: string, events: ForeignEvent[]): Promise<void> {
	const series = new Map<string, string>();

	for (const event of events) {
		const init = importedInit(event, calendarId);
		const seriesId = event.recurrenceKey ? series.get(event.uid) : undefined;
		if (!seriesId) {
			const { id } = await saveEvent(sync, init);
			series.set(event.uid, id);
			continue;
		}
		await saveEvent(sync, { ...init, uid: null, recurrenceId: seriesId });
		await excludeOccurrence(sync, { id: seriesId }, event.recurrenceKey!);
	}
}
