import type { Occurrence } from '@axium/calendar/client/occurrences';
import { invitationOf, withInvitations, zonedEvents } from '@axium/calendar/client/sync';
import { firstDayOfWeek, startOfWeek } from '@axium/calendar/common';
import type { AccountInfo } from '@axium/mobile/account';
import { backgroundColor, textColor } from '@axium/mobile/color';
import { newAction } from '@axium/mobile/intents';
import { launchIntent } from '@axium/mobile/notifications';
import {
	defineWidget,
	listViews,
	receiveWidgetBroadcast,
	remoteViews,
	setBackground,
	setClick,
	setContent,
	setText,
	setTint,
	type ListContent,
	type Widget,
	type WidgetColors,
} from '@axium/mobile/widgets';
import { text } from '@james-pre/locales';
import { Color } from '@nativescript/core';
import { isAllDay, isOn, timesOn } from './layout';
import { eventColor, shownOccurrences } from './store.svelte';
import { calendarSync } from './sync';

/** How far ahead events are listed, in days */
const listedDays = 30;

/** Events the user hasn't declined, by when they start */
function occurrences(
	{ userId }: AccountInfo,
	sync: ReturnType<typeof calendarSync>,
	start: Temporal.PlainDate,
	days: number
): Occurrence[] {
	const stored = sync.get('events');
	const timeZone = Temporal.Now.timeZoneId();
	const events = zonedEvents(stored, withInvitations(sync.get('calendars'), stored), timeZone).filter(
		event => invitationOf(event, userId)?.status != 'declined'
	);
	return shownOccurrences(events, start.toZonedDateTime(timeZone), start.add({ days }).toZonedDateTime(timeZone));
}

function isOver({ event }: Occurrence): boolean {
	return event.end.epochMilliseconds <= Date.now();
}

function dayName(day: Temporal.PlainDate): string {
	const distance = Temporal.Now.plainDateISO().until(day, { largestUnit: 'days' }).days;
	const date = day.toLocaleString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
	return distance ? date : `${text('calendar.today')}, ${date}`;
}

function eventUrl({ event, source }: Occurrence): string {
	return `/calendar?event=${source.id}&at=${event.start.epochMilliseconds}`;
}

function dayRows(day: Temporal.PlainDate, events: Occurrence[]): ListContent['rows'] {
	if (!events.length) return [];
	return [
		{ key: day.toString(), heading: dayName(day), isStrong: day.equals(Temporal.Now.plainDateISO()), url: `/calendar?date=${day}` },
		...events.map(occurrence => ({
			key: `${day}:${occurrence.source.id}:${occurrence.event.start.epochMilliseconds}`,
			title: occurrence.event.summary || text('calendar.mobile.untitled'),
			detail: [timesOn(occurrence, day), occurrence.event.location].filter(Boolean).join(', '),
			color: new Color(backgroundColor(eventColor(occurrence.event))),
			url: eventUrl(occurrence),
		})),
	];
}

function addButton(): ListContent['add'] {
	return { label: text('calendar.new_event'), intent: launchIntent('/calendar').setAction(newAction) };
}

defineWidget({
	provider: 'app.axium.WidgetProvider',
	sync: calendarSync,
	render(widget) {
		const today = Temporal.Now.plainDateISO();
		const upcoming = occurrences(widget.account, calendarSync(widget.account), today, listedDays).filter(
			occurrence => !isOver(occurrence)
		);
		const days = Array.from({ length: listedDays }, (_, i) => today.add({ days: i }));

		return listViews(widget, {
			title: today.toLocaleString(undefined, { weekday: 'short', month: 'long', day: 'numeric' }),
			url: `/calendar?date=${today}`,
			add: addButton(),
			rows: days.flatMap(day =>
				dayRows(
					day,
					upcoming.filter(occurrence => isOn(occurrence, day)).sort((first, second) => +isAllDay(second) - +isAllDay(first))
				)
			),
			empty: text('calendar.mobile.nothing_soon', { count: listedDays }),
		});
	},
	nextChange(account) {
		const ongoing = occurrences(account, calendarSync(account), Temporal.Now.plainDateISO(), 1).filter(
			occurrence => !isOver(occurrence)
		);
		return ongoing.map(({ event }) => event.end.toInstant()).sort(Temporal.Instant.compare)[0] ?? null;
	},
});

/** The height of a day's number and of each event under it, in device-independent pixels */
const numberHeight = 24,
	eventHeight = 17,
	/** What is above the weeks */
	headerHeight = 80;

function dayViews(
	day: Temporal.PlainDate,
	{
		month,
		today,
		limit,
		events,
		colors,
	}: { month: number; today: Temporal.PlainDate; limit: number; events: Occurrence[]; colors: WidgetColors }
): android.widget.RemoteViews {
	const views = remoteViews('day');
	const isToday = day.equals(today);
	setText(views, 'number', String(day.day), isToday ? colors.background : day.month == month ? colors.text : colors.subtle);
	setBackground(views, 'number', isToday ? colors.strong : null);
	setClick(views, 'day', launchIntent(`/calendar?date=${day}`));

	const isFull = events.length > limit;
	const shown = events.slice(0, isFull ? limit - 1 : limit).map(({ event }) => {
		const chip = remoteViews('event');
		const color = eventColor(event);
		const written = textColor(color);
		setText(
			chip,
			'event',
			event.summary || text('calendar.mobile.untitled'),
			written.startsWith('#') ? new Color(written) : colors.text
		);
		setBackground(chip, 'event', new Color(backgroundColor(color)));
		return chip;
	});

	if (isFull) {
		const more = remoteViews('event');
		setText(more, 'event', `+${events.length - shown.length}`, colors.subtle);
		setBackground(more, 'event', null);
		shown.push(more);
	}
	setContent(views, 'events', shown);
	return views;
}

function monthViews({ account, colors, height }: Widget): android.widget.RemoteViews {
	const today = Temporal.Now.plainDateISO();
	const month = today.toPlainYearMonth();
	const start = startOfWeek(month.toPlainDate({ day: 1 }), firstDayOfWeek());
	const weekCount = Math.ceil((start.until(month.toPlainDate({ day: month.daysInMonth })).days + 1) / 7);
	const all = occurrences(account, calendarSync(account), start, weekCount * 7);
	const limit = Math.max(0, Math.floor(((height - headerHeight) / weekCount - numberHeight) / eventHeight));

	const views = remoteViews('month');
	setTint(views, 'background', colors.background);
	setText(views, 'title', today.toLocaleString(undefined, { month: 'long' }), colors.strong);
	setClick(views, 'title', launchIntent(`/calendar?date=${today}`));

	const add = addButton()!;
	setTint(views, 'add_background', colors.button);
	setTint(views, 'add_icon', colors.strong);
	setClick(views, 'add', add.intent);

	const week = (cells: android.widget.RemoteViews[]) => {
		const row = remoteViews('week');
		setContent(row, 'week', cells);
		return row;
	};

	setContent(
		views,
		'weekdays',
		Array.from({ length: 7 }, (_, i) => {
			const cell = remoteViews('weekday');
			setText(cell, 'weekday', start.add({ days: i }).toLocaleString(undefined, { weekday: 'narrow' }), colors.subtle);
			return cell;
		})
	);
	setContent(
		views,
		'weeks',
		Array.from({ length: weekCount }, (_, i) =>
			week(
				Array.from({ length: 7 }, (_, column) => {
					const day = start.add({ weeks: i, days: column });
					return dayViews(day, {
						month: month.month,
						today,
						limit,
						events: all.filter(occurrence => isOn(occurrence, day)),
						colors,
					});
				})
			)
		)
	);
	return views;
}

defineWidget({ provider: 'app.axium.MonthWidgetProvider', sync: calendarSync, render: monthViews });

@NativeClass()
@JavaProxy('app.axium.MonthWidgetProvider')
export class MonthWidgetProvider extends android.appwidget.AppWidgetProvider {
	onReceive(_context: android.content.Context, intent: android.content.Intent): void {
		receiveWidgetBroadcast(intent);
	}
}
