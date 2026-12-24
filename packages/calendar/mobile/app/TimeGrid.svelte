<!--
	@component
	The events of one or more days, placed by time of day.
-->

<script lang="ts">
	import type { Occurrence } from '@axium/calendar/client/occurrences';
	import { formatEventTimes } from '@axium/calendar/common';
	import { backgroundColor, textColor } from '@axium/mobile/color';
	import { text } from '@james-pre/locales';
	import type { ScrollView, TapGestureEventData } from '@nativescript/core';
	import EventChip from './EventChip.svelte';
	import { isAllDay, isOn, placeEvents } from './layout';
	import { answerStyle, eventColor, occurrencesBetween, store } from './store.svelte';

	const {
		days,
		now,
		scroll,
		hourHeight,
		onopen,
		oncreate,
		onday,
	}: {
		days: Temporal.PlainDate[];
		now: Temporal.ZonedDateTime;
		/** Where the hours are scrolled to, shared between pages */
		scroll: { offset: number; views: Set<ScrollView>; isZooming: boolean };
		hourHeight: number;
		onopen(occurrence: Occurrence): void;
		/** Runs with the time that was tapped */
		oncreate(start: Temporal.ZonedDateTime): void;
		onday(day: Temporal.PlainDate): void;
	} = $props();

	/** How many all-day events are shown before the rest are only counted */
	const allDayLimit = 3;

	const columns = $derived(`52, ${days.map(() => '*').join(', ')}`);
	const isSingle = $derived(days.length == 1);
	const today = $derived(now.toPlainDate());

	const hours = Array.from({ length: 23 }, (_, i) => ({
		hour: i + 1,
		label: Temporal.PlainTime.from({ hour: i + 1 }).toLocaleString(undefined, { hour: 'numeric' }),
	}));

	const occurrences = $derived(occurrencesBetween(days[0], days.at(-1)!.add({ days: 1 })));

	const shown = $derived(
		days.map(day => {
			const ofDay = occurrences.filter(occurrence => isOn(occurrence, day));
			return {
				day,
				allDay: ofDay.filter(isAllDay),
				placed: placeEvents(
					ofDay.filter(occurrence => !isAllDay(occurrence)),
					day
				),
			};
		})
	);

	let view: ScrollView | undefined;

	function setup(loaded: ScrollView): void {
		view = loaded;
		scroll.views.add(loaded);
	}

	/** Creates an event at the half hour that was tapped. */
	function create(event: TapGestureEventData, day: Temporal.PlainDate): void {
		const halfHour = Math.min(47, Math.max(0, Math.floor((event.getY() / hourHeight) * 2)));
		const time = Temporal.PlainTime.from({ hour: Math.floor(halfHour / 2), minute: (halfHour % 2) * 30 });
		oncreate(day.toZonedDateTime({ timeZone: store.timeZone, plainTime: time }));
	}
</script>

<gridLayout rows="auto, auto, *">
	<gridLayout row="0" rows="auto" {columns} class="days">
		{#each days as day, i (day.toString())}
			<stackLayout col={i + 1} class="day" ontap={() => onday(day)}>
				<label class="subtle weekday" text={day.toLocaleString(undefined, { weekday: 'short' })} />
				<label class={day.equals(today) ? 'number today' : 'number'} text={String(day.day)} />
			</stackLayout>
		{/each}
	</gridLayout>

	<gridLayout row="1" rows="auto" {columns} class="all-day">
		{#each shown as { day, allDay }, i (day.toString())}
			{const limit = $derived(allDay.length > allDayLimit ? allDayLimit - 1 : allDayLimit)}
			<stackLayout col={i + 1}>
				{#each isSingle ? allDay : allDay.slice(0, limit) as occurrence (occurrence.source.id + occurrence.event.start.epochMilliseconds)}
					<EventChip event={occurrence.event} ontap={() => onopen(occurrence)} />
				{/each}
				{#if !isSingle && allDay.length > limit}
					<label class="subtle more" text="+{allDay.length - limit}" ontap={() => onday(day)} />
				{/if}
			</stackLayout>
		{/each}
	</gridLayout>

	<scrollView
		row="2"
		onloaded={event => setup(event.object as ScrollView)}
		onunloaded={event => scroll.views.delete(event.object as ScrollView)}
		onscroll={event => {
			if (!scroll.isZooming) scroll.offset = event.scrollY;
		}}
	>
		<gridLayout height={hourHeight * 24} {columns} onlayoutChanged={() => view?.scrollToVerticalOffset(scroll.offset, false)}>
			{#each hours as { hour, label }}
				<label col="0" class="subtle hour" text={label} marginTop="{hour / 0.24}%" translateY={-8} verticalAlignment="top" />
				<stackLayout col="1" colSpan={days.length} class="line" marginTop="{hour / 0.24}%" verticalAlignment="top" />
			{/each}

			{#each shown as { day, placed }, i (day.toString())}
				<gridLayout col={i + 1} class="column">
					<!-- taps on events would also reach this if it were around them -->
					<stackLayout ontap={event => create(event as TapGestureEventData, day)} />
					{#each placed as { occurrence, start, end, column, columns: total } (occurrence.source.id + occurrence.event.start.epochMilliseconds)}
						{const { event } = $derived(occurrence)}
						{const color = $derived(eventColor(event))}
						<gridLayout
							class="event"
							style="background-color: {backgroundColor(color)}; color: {textColor(color)}; {answerStyle(event)}"
							verticalAlignment="top"
							horizontalAlignment="left"
							marginTop="{start / 14.4}%"
							height="{(end - start) / 14.4}%"
							width="{100 / total}%"
							marginLeft="{(100 / total) * column}%"
							ontap={() => onopen(occurrence)}
						>
							<stackLayout verticalAlignment="top">
								<label
									class={isSingle ? 'summary single' : 'summary'}
									text={event.summary || text('calendar.mobile.untitled')}
									textWrap
								/>
								{#if isSingle && ((end - start) / 60) * hourHeight >= 42}
									<label class="subtle times" text={formatEventTimes(event)} textWrap />
								{/if}
								{#if isSingle && event.location && ((end - start) / 60) * hourHeight >= 56}
									<label class="subtle times" text={event.location} />
								{/if}
							</stackLayout>
						</gridLayout>
					{/each}
				</gridLayout>
				{#if day.equals(today)}
					<stackLayout
						col={i + 1}
						class="now"
						marginTop="{(now.hour * 60 + now.minute) / 14.4}%"
						verticalAlignment="top"
						isUserInteractionEnabled={false}
					/>
				{/if}
			{/each}
		</gridLayout>
	</scrollView>
</gridLayout>

<style>
	.day {
		padding: 4 0;
	}

	.weekday {
		font-size: 12;
		text-align: center;
	}

	.number {
		width: 32;
		height: 32;
		line-height: 0;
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

	.all-day {
		padding-bottom: 4;
		border-bottom-width: 1;
		border-bottom-color: var(--border-alt-color);
	}

	.more {
		font-size: 11;
		padding: 0 5;
	}

	.hour {
		font-size: 11;
		text-align: right;
		margin-right: 8;
	}

	.line {
		height: 1;
		background-color: var(--bg-alt);
	}

	.column {
		border-left-width: 1;
		border-left-color: var(--bg-alt);
	}

	.event {
		border-radius: 6;
		padding: 2 4;
		border-width: 1;
		border-color: var(--bg-normal);
	}

	.summary {
		font-size: 11;
	}

	.summary.single {
		font-size: 14;
	}

	.times {
		font-size: 10;
	}

	.now {
		height: 2;
		background-color: var(--fg-danger);
	}
</style>
