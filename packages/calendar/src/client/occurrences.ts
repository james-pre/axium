import { rrulestr } from './rrule.js';
import { fromRRuleDate, occurrenceKey, toRRuleDate, type ZonedEvent } from '../common.js';

/** One time an event happens */
export interface Occurrence {
	/** The event with the times of this occurrence */
	event: ZonedEvent;
	/** The event as it is stored, which starts at the first occurrence */
	source: ZonedEvent;
}

function overlaps({ start, end }: ZonedEvent, rangeStart: Temporal.ZonedDateTime, rangeEnd: Temporal.ZonedDateTime): boolean {
	return (
		Temporal.ZonedDateTime.compare(start, rangeEnd) < 0 &&
		(Temporal.ZonedDateTime.compare(end, rangeStart) > 0 || start.equals(rangeStart))
	);
}

/** Each time `source` happens between two times, which includes occurrences that are only partly between them */
export function occurrencesOf(source: ZonedEvent, rangeStart: Temporal.ZonedDateTime, rangeEnd: Temporal.ZonedDateTime): Occurrence[] {
	if (!source.recurrence) return overlaps(source, rangeStart, rangeEnd) ? [{ event: source, source }] : [];

	const rule = rrulestr('RRULE:' + source.recurrence, { dtstart: toRRuleDate(source.start) });
	const length = source.start.until(source.end, { largestUnit: 'days' });
	const excluded = new Set(source.recurrenceExcludes);

	return rule
		.between(toRRuleDate(rangeStart.subtract(length)), toRRuleDate(rangeEnd), true)
		.map(date => {
			const start = fromRRuleDate(date, source.start.timeZoneId);
			return { event: { ...source, start, end: start.add(length) }, source };
		})
		.filter(({ event }) => overlaps(event, rangeStart, rangeEnd) && !excluded.has(occurrenceKey(event)));
}
