import type { Occurrence } from '@axium/calendar/client/occurrences';
import { formatEventTimes } from '@axium/calendar/common';
import { text } from '@james-pre/locales';

/** Where an event is drawn on a day */
export interface PlacedEvent {
	occurrence: Occurrence;
	/** Minutes after midnight, limited to the day */
	start: number;
	end: number;
	/** Which of `columns` side by side the event is in, when others happen at the same time */
	column: number;
	columns: number;
}

/** How long events are drawn at least, in minutes */
const minimumLength = 25;

const minutesInDay = 24 * 60;

function minuteOfDay(time: Temporal.ZonedDateTime, day: Temporal.PlainDate): number {
	const order = Temporal.PlainDate.compare(time.toPlainDate(), day);
	if (order) return order < 0 ? 0 : minutesInDay;
	return time.hour * 60 + time.minute;
}

/** Whether an event is drawn above the hours rather than among them */
export function isAllDay({ event }: Occurrence): boolean {
	return event.isAllDay || event.start.until(event.end).total('hours') >= 24;
}

export function isOn({ event }: Occurrence, day: Temporal.PlainDate): boolean {
	const last = Temporal.ZonedDateTime.compare(event.end, event.start) > 0 ? event.end.subtract({ nanoseconds: 1 }) : event.end;
	return Temporal.PlainDate.compare(event.start.toPlainDate(), day) <= 0 && Temporal.PlainDate.compare(last.toPlainDate(), day) >= 0;
}

/** Places the events of a day, putting ones at the same time side by side. */
export function placeEvents(occurrences: Occurrence[], day: Temporal.PlainDate): PlacedEvent[] {
	const placed = occurrences
		.map(occurrence => {
			const start = Math.min(minuteOfDay(occurrence.event.start, day), minutesInDay - minimumLength);
			return {
				occurrence,
				start,
				end: Math.max(minuteOfDay(occurrence.event.end, day), start + minimumLength),
				column: 0,
				columns: 1,
			};
		})
		.sort((first, second) => first.start - second.start || second.end - first.end);

	/** Events that overlap each other, directly or through others */
	let group: PlacedEvent[] = [];
	let groupEnd = 0;
	const columnEnds: number[] = [];

	const closeGroup = () => {
		for (const event of group) event.columns = columnEnds.length;
		group = [];
		columnEnds.length = 0;
	};

	for (const event of placed) {
		if (event.start >= groupEnd) closeGroup();
		const free = columnEnds.findIndex(end => end <= event.start);
		event.column = free == -1 ? columnEnds.length : free;
		columnEnds[event.column] = event.end;
		groupEnd = Math.max(groupEnd, event.end);
		group.push(event);
	}
	closeGroup();

	return placed;
}

/** When an event happens on a day, which may only have its start or end */
export function timesOn(occurrence: Occurrence, day: Temporal.PlainDate): string {
	if (isAllDay(occurrence)) return '';
	const { start, end } = occurrence.event;
	if (start.toPlainDate().equals(end.toPlainDate())) return formatEventTimes(occurrence.event);
	if (start.toPlainDate().equals(day)) return timeText(start);
	return text('calendar.mobile.until', { time: timeText(end) });
}

function timeText(time: Temporal.ZonedDateTime): string {
	return time.toPlainTime().toLocaleString(undefined, { timeStyle: 'short' });
}
