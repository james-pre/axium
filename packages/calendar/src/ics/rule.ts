import { toDateTime } from '../common.js';

const untilPattern = /UNTIL=(\d{8})(?:T(\d{6})Z?)?/;

/** Writes a stored recurrence rule, whose end is a local time, the way iCalendar does with the end in UTC. */
export function toStandardRule(recurrence: string, timeZone: string, isAllDay: boolean): string {
	return recurrence.replace(untilPattern, (_, date: string, time?: string) => {
		if (isAllDay) return 'UNTIL=' + date;
		const local = Temporal.PlainDateTime.from(`${date}T${time ?? '235959'}`);
		return 'UNTIL=' + toDateTime(local.toZonedDateTime(timeZone).toInstant());
	});
}

/** Reads an iCalendar recurrence rule into the way it is stored. */
export function fromStandardRule(recurrence: string, timeZone: string, isAllDay: boolean): string {
	return recurrence.replace(untilPattern, (_, date: string, time?: string) => {
		if (isAllDay || !time) return `UNTIL=${date}T235959Z`;
		const local = Temporal.Instant.from(`${date}T${time}Z`).toZonedDateTimeISO(timeZone);
		const [localDate, localTime] = local.toPlainDateTime().toString({ smallestUnit: 'second' }).replaceAll(/[-:]/g, '').split('T');
		return `UNTIL=${localDate}T${localTime}Z`;
	});
}
