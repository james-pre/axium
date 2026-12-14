import { fetchAPI } from '@axium/client/requests';
import type { AttendeeInit, Calendar, Event, EventData, EventFilter, EventInit } from '../common.js';

export async function getEvents(calendars: Calendar[], filter: EventFilter): Promise<Event[]> {
	const events: Event[] = [];

	for (const cal of calendars) {
		const calEvents: Event[] = await fetchAPI('GET', 'calendars/:id/events', filter, cal.id);
		for (const event of calEvents) {
			event.calendar = cal;
			events.push(event);
		}
	}

	return events;
}

export interface EventInitFormData extends Record<Exclude<keyof EventData, 'attendees' | 'recurrenceExcludes'>, string> {}

export interface EventInitProp extends Omit<EventData, 'start' | 'end'> {
	start: Temporal.ZonedDateTime;
	end: Temporal.ZonedDateTime;
	attendees: AttendeeInit[];
	calendar?: Calendar;
}

export function toEventInit(prop: EventInitProp): EventInit {
	return {
		...prop,
		start: new Date(prop.start.epochMilliseconds),
		end: new Date(prop.end.epochMilliseconds),
		sendEmails: false,
	};
}
