import { text } from '@james-pre/locales';
import { rrulestr } from 'rrule';
import {
	byDays,
	longWeekDay,
	occurrenceKey,
	toByDay,
	toDate,
	toRRuleDate,
	weekDayOfMonth,
	withOrdinalSuffix,
	type ZonedEvent,
} from '../common.js';

export const presetKinds = ['none', 'daily', 'weekly', 'monthly_by_weekday', 'monthly_by_day', 'yearly'] as const;

export type PresetKind = (typeof presetKinds)[number];

function nthWeekday(start: Temporal.ZonedDateTime): string {
	return Math.ceil(start.day / 7) + toByDay(start);
}

/** Common ways for an event starting at `start` to repeat, as iCalendar recurrence rules */
export function recurrencePresets(start: Temporal.ZonedDateTime): Record<PresetKind, string> {
	return {
		none: '',
		daily: 'FREQ=DAILY',
		weekly: `FREQ=WEEKLY;BYDAY=${toByDay(start)}`,
		monthly_by_weekday: `FREQ=MONTHLY;BYDAY=${nthWeekday(start)}`,
		monthly_by_day: `FREQ=MONTHLY;BYMONTHDAY=${start.day}`,
		yearly: `FREQ=YEARLY;BYMONTH=${start.month};BYMONTHDAY=${start.day}`,
	};
}

export function presetText(kind: PresetKind, start: Temporal.ZonedDateTime): string {
	switch (kind) {
		case 'none':
		case 'daily':
			return text(`event_init.recurrence.${kind}`);
		case 'weekly':
			return text('event_init.recurrence.weekly', { day: longWeekDay(start) });
		case 'monthly_by_weekday':
			return text('event_init.recurrence.monthly_on', { day: weekDayOfMonth(start) });
		case 'monthly_by_day':
			return text('event_init.recurrence.monthly_on', { day: withOrdinalSuffix(start.day) });
		case 'yearly':
			return text('event_init.recurrence.yearly', { date: start.toLocaleString(undefined, { month: 'long', day: 'numeric' }) });
	}
}

/** Which preset a recurrence rule is, or `'custom'` */
export function recurrenceKind(recurrence: string | null | undefined, start: Temporal.ZonedDateTime): PresetKind | 'custom' {
	if (!recurrence) return 'none';
	const presets = recurrencePresets(start);
	return presetKinds.find(kind => presets[kind] == recurrence) ?? 'custom';
}

export const frequencies = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'] as const;

export type Frequency = (typeof frequencies)[number];

export const frequencyKeys = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month', YEARLY: 'year' } as const;

/** The parts of a recurrence rule that can be chosen, with the rest coming from when the event starts */
export interface CustomRecurrence {
	frequency: Frequency;
	interval: number;
	/** Days of the week from 1 (Monday) to 7 (Sunday), for weekly events */
	weekdays: number[];
	/** Whether monthly events repeat on the same day of the month or the same weekday */
	monthlyMode: 'day' | 'weekday';
	end: { type: 'never' } | { type: 'on'; date: Temporal.PlainDate } | { type: 'after'; count: number };
}

export function defaultRecurrence(start: Temporal.ZonedDateTime): CustomRecurrence {
	return { frequency: 'WEEKLY', interval: 1, weekdays: [start.dayOfWeek], monthlyMode: 'day', end: { type: 'never' } };
}

export function buildRecurrence(
	{ frequency, interval, weekdays, monthlyMode, end }: CustomRecurrence,
	start: Temporal.ZonedDateTime
): string {
	const parts = [`FREQ=${frequency}`, `INTERVAL=${interval}`];

	if (frequency == 'WEEKLY') parts.push(`BYDAY=${byDays.filter((_, i) => weekdays.includes(i + 1)).join(',')}`);
	if (frequency == 'MONTHLY') parts.push(monthlyMode == 'weekday' ? `BYDAY=${nthWeekday(start)}` : `BYMONTHDAY=${start.day}`);
	if (frequency == 'YEARLY') parts.push(`BYMONTH=${start.month}`, `BYMONTHDAY=${start.day}`);

	if (end.type == 'on') parts.push(`UNTIL=${toDate(end.date)}T235959Z`);
	if (end.type == 'after') parts.push(`COUNT=${end.count}`);

	return parts.join(';');
}

/** Reads a recurrence rule, or `null` when it has parts that can't be chosen. */
export function parseRecurrence(recurrence: string, start: Temporal.ZonedDateTime): CustomRecurrence | null {
	const { FREQ, INTERVAL, BYDAY, BYMONTHDAY, BYMONTH, UNTIL, COUNT, WKST, ...others } = Object.fromEntries(
		recurrence.split(';').map(part => part.split('='))
	) as Record<string, string | undefined>;

	const frequency = frequencies.find(frequency => frequency == FREQ);
	if (!frequency || Object.keys(others).length) return null;

	const days = BYDAY?.split(',') ?? [];
	const isWeekday = days.length == 1 && days[0] == nthWeekday(start);

	if (frequency == 'WEEKLY' ? days.some(day => !byDays.includes(day as any)) : days.length && !(frequency == 'MONTHLY' && isWeekday))
		return null;
	if (BYMONTHDAY && (frequency == 'DAILY' || frequency == 'WEEKLY' || Number(BYMONTHDAY) != start.day)) return null;
	if (BYMONTH && (frequency != 'YEARLY' || Number(BYMONTH) != start.month)) return null;

	const until = UNTIL && /^(\d{4})(\d{2})(\d{2})/.exec(UNTIL);

	return {
		frequency,
		interval: Number(INTERVAL ?? 1),
		weekdays: days.length && frequency == 'WEEKLY' ? days.map(day => byDays.indexOf(day as any) + 1) : [start.dayOfWeek],
		monthlyMode: isWeekday ? 'weekday' : 'day',
		end: until
			? { type: 'on', date: Temporal.PlainDate.from(until.slice(1).join('-')) }
			: COUNT
				? { type: 'after', count: Number(COUNT) }
				: { type: 'never' },
	};
}

/** Moves the occurrences an event skips along with its start, so the same ones are still skipped. */
export function movedExcludes(
	{ start, isAllDay, recurrenceExcludes }: Pick<ZonedEvent, 'start' | 'isAllDay' | 'recurrenceExcludes'>,
	moved: Pick<ZonedEvent, 'start' | 'isAllDay'>
): string[] {
	const distance = start.toPlainDateTime().until(moved.start.toPlainDateTime());
	return (recurrenceExcludes ?? []).map(key => {
		const skipped = isAllDay
			? Temporal.PlainDate.from(key).toZonedDateTime(start.timeZoneId)
			: Temporal.Instant.from(key).toZonedDateTimeISO(start.timeZoneId);
		return occurrenceKey({
			start: skipped.toPlainDateTime().add(distance).toZonedDateTime(start.timeZoneId),
			isAllDay: moved.isAllDay,
		});
	});
}

/** Describes how an event repeats. */
export function recurrenceText({ recurrence, start }: Pick<ZonedEvent, 'recurrence' | 'start'>): string {
	if (!recurrence) return '';
	const description = rrulestr('RRULE:' + recurrence, { dtstart: toRRuleDate(start) }).toText();
	return description[0].toUpperCase() + description.slice(1);
}
