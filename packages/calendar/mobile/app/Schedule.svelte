<!--
	@component
	Upcoming and past events as a list, which grows when scrolled to its end.
-->

<script lang="ts">
	import type { Occurrence } from '@axium/calendar/client/occurrences';
	import { formatEventTimes } from '@axium/calendar/common';
	import { backgroundColor, textColor } from '@axium/mobile/color';
	import { text } from '@james-pre/locales';
	import { Template } from '@nativescript-community/svelte-native/components';
	import { Utils, type ListView } from '@nativescript/core';
	import { isAllDay, isOn } from './layout';
	import { eventColor, occurrencesBetween } from './store.svelte';

	const {
		date,
		today,
		refreshing,
		onrefresh,
		onopen,
		onmonth,
	}: {
		/** The day to start at */
		date: Temporal.PlainDate;
		today: Temporal.PlainDate;
		refreshing: boolean;
		onrefresh(): void;
		onopen(occurrence: Occurrence): void;
		/** Runs when another day is scrolled to */
		onmonth(day: Temporal.PlainDate): void;
	} = $props();

	type Entry = { month: Temporal.PlainDate } | { day: Temporal.PlainDate; occurrence: Occurrence | null; isFirst: boolean };

	const step = { months: 6 };

	let extraSteps = $state(0);

	const start = $derived(date.with({ day: 1 }).subtract({ months: 3 }));
	const end = $derived(date.with({ day: 1 }).add({ months: step.months * (extraSteps + 1) + 1 }));

	const entries = $derived.by(() => {
		const occurrences = occurrencesBetween(start, end);
		const byDay = new Map<string, Occurrence[]>();
		for (const occurrence of occurrences) {
			let day = occurrence.event.start.toPlainDate();
			if (Temporal.PlainDate.compare(day, start) < 0) day = start;
			for (; isOn(occurrence, day) && Temporal.PlainDate.compare(day, end) < 0; day = day.add({ days: 1 })) {
				const key = day.toString();
				const ofDay = byDay.get(key);
				if (ofDay) ofDay.push(occurrence);
				else byDay.set(key, [occurrence]);
			}
		}

		// today and the day to start at are shown even without events
		for (const day of [today, date]) {
			if (Temporal.PlainDate.compare(day, start) >= 0 && Temporal.PlainDate.compare(day, end) < 0 && !byDay.has(day.toString()))
				byDay.set(day.toString(), []);
		}

		const entries: Entry[] = [];
		let month: number | undefined;
		for (const [key, ofDay] of [...byDay].sort(([first], [second]) => (first < second ? -1 : 1))) {
			const day = Temporal.PlainDate.from(key);
			if (day.month != month) entries.push({ month: day });
			month = day.month;
			ofDay.sort((first, second) => +isAllDay(second) - +isAllDay(first));
			if (!ofDay.length) entries.push({ day, occurrence: null, isFirst: true });
			for (const [i, occurrence] of ofDay.entries()) entries.push({ day, occurrence, isFirst: !i });
		}
		return entries;
	});

	function dayOf(entry: Entry): Temporal.PlainDate {
		return 'month' in entry ? entry.month : entry.day;
	}

	/** When an event happens on a day, which may only have its start or end */
	function timesOn(occurrence: Occurrence, day: Temporal.PlainDate): string {
		if (isAllDay(occurrence)) return '';
		const { start, end } = occurrence.event;
		if (start.toPlainDate().equals(end.toPlainDate())) return formatEventTimes(occurrence.event);
		if (start.toPlainDate().equals(day)) return timeText(start);
		return text('calendar.mobile.until', { time: timeText(end) });
	}

	function timeText(time: Temporal.ZonedDateTime): string {
		return time.toPlainTime().toLocaleString(undefined, { timeStyle: 'short' });
	}

	let list: ListView | undefined;

	/** The first day in the list that is visible */
	let visible: Temporal.PlainDate | undefined;

	function scrollTo(day: Temporal.PlainDate): void {
		const index = entries.findIndex(entry => 'day' in entry && Temporal.PlainDate.compare(entry.day, day) >= 0);
		const position = index == -1 ? entries.length - 1 : index;
		(list?.android as android.widget.ListView | undefined)?.setSelection(position);
	}

	function setup(listView: ListView): void {
		list = listView;
		const view = listView.android as android.widget.ListView;
		view.setOnScrollListener(
			new android.widget.AbsListView.OnScrollListener({
				onScroll(_view, first, count, total) {
					const entry = entries[first];
					if (!entry) return;
					const day = dayOf(entry);
					if (!visible || !visible.equals(day)) onmonth((visible = day));
					if (total && first + count >= total - 3 && total == entries.length)
						setTimeout(() => extraSteps < 20 && total == entries.length && extraSteps++);
				},
				onScrollStateChanged() {},
			})
		);
		// keeps the last events clear of the floating button
		view.setClipToPadding(false);
		view.setPadding(0, 0, 0, Utils.layout.toDevicePixels(96));
		scrollTo(date);
	}

	$effect(() => {
		const day = date;
		setTimeout(() => scrollTo(day));
	});

	function open(index: number): void {
		const entry = entries[index];
		if ('day' in entry && entry.occurrence) onopen(entry.occurrence);
	}
</script>

<pullToRefresh {refreshing} {onrefresh}>
	<listView
		items={entries}
		itemTemplateSelector={(entry: Entry) => ('month' in entry ? 'month' : 'event')}
		onitemTap={event => open(event.index)}
		onloaded={event => setup(event.object as ListView)}
		separatorColor="transparent"
	>
		<Template key="month">
			{#snippet children({ item })}
				<label
					class="heading month"
					text={(item as { month: Temporal.PlainDate }).month.toLocaleString(undefined, { month: 'long', year: 'numeric' })}
				/>
			{/snippet}
		</Template>
		<Template key="event">
			{#snippet children({ item })}
				{const { day, occurrence, isFirst } = $derived(item as Extract<Entry, { day: unknown }>)}
				<gridLayout rows="auto" columns="64, *" class={isFirst ? 'ScheduleRow first' : 'ScheduleRow'}>
					<stackLayout col="0" visibility={isFirst ? 'visible' : 'hidden'}>
						<label class="subtle weekday" text={day.toLocaleString(undefined, { weekday: 'short' })} />
						<label class={day.equals(today) ? 'number today' : 'number'} text={String(day.day)} />
					</stackLayout>
					{#if occurrence}
						{const { event } = $derived(occurrence)}
						{const color = $derived(eventColor(event))}
						<stackLayout col="1" class="event" style="background-color: {backgroundColor(color)}; color: {textColor(color)}">
							<label class="summary" text={event.summary || text('calendar.mobile.untitled')} />
							{const details = $derived([timesOn(occurrence, day), event.location].filter(Boolean).join(', '))}
							<label class="subtle" text={details} visibility={details ? 'visible' : 'collapse'} />
						</stackLayout>
					{:else}
						<label col="1" class="subtle nothing" text={text('calendar.mobile.no_events')} verticalAlignment="middle" />
					{/if}
				</gridLayout>
			{/snippet}
		</Template>
	</listView>
</pullToRefresh>

<style>
	.month {
		margin: 20 20 8 20;
		font-size: 16;
	}

	.ScheduleRow {
		padding: 2 16 2 8;
	}

	.ScheduleRow.first {
		padding-top: 10;
	}

	.weekday {
		font-size: 12;
		text-align: center;
	}

	.number {
		width: 32;
		height: 32;
		border-radius: 16;
		text-align: center;
		vertical-align: middle;
		horizontal-align: center;
	}

	.number.today {
		background-color: var(--fg-strong);
		color: var(--bg-normal);
		font-weight: bold;
	}

	.event {
		border-radius: 10;
		padding: 10 14;
		min-height: 44;
	}

	.nothing {
		padding: 0 4;
	}
</style>
