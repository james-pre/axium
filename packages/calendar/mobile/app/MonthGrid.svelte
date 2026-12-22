<!--
	@component
	The weeks of a month with the events of each day.
-->

<script lang="ts">
	import { startOfWeek } from '@axium/calendar/common';
	import { AccessibilityRole, type EventData, type View } from '@nativescript/core';
	import EventChip from './EventChip.svelte';
	import { isOn } from './layout';
	import { occurrencesBetween } from './store.svelte';

	const {
		month,
		today,
		firstDay,
		onday,
	}: {
		month: Temporal.PlainYearMonth;
		today: Temporal.PlainDate;
		/** From 1 (Monday) to 7 (Sunday) */
		firstDay: number;
		onday(day: Temporal.PlainDate): void;
	} = $props();

	const chipHeight = 17;
	const numberHeight = 28;

	const start = $derived(startOfWeek(month.toPlainDate({ day: 1 }), firstDay));
	const weekCount = $derived(Math.ceil((start.until(month.toPlainDate({ day: month.daysInMonth })).days + 1) / 7));
	const occurrences = $derived(occurrencesBetween(start, start.add({ weeks: weekCount })));

	const days = $derived(
		Array.from({ length: weekCount * 7 }, (_, i) => {
			const day = start.add({ days: i });
			return { day, row: Math.floor(i / 7), column: i % 7, occurrences: occurrences.filter(occurrence => isOn(occurrence, day)) };
		})
	);

	let height = $state(0);

	/** How many events fit on a day */
	const limit = $derived(Math.max(1, Math.floor((height / weekCount - numberHeight) / chipHeight)));

	function watchHeight(event: EventData): void {
		const view = event.object as View;
		const measure = () => (height = view.getActualSize().height);
		view.off('layoutChanged');
		view.on('layoutChanged', measure);
		measure();
	}
</script>

<gridLayout rows="auto, *">
	<gridLayout row="0" rows="auto" columns="*, *, *, *, *, *, *" class="weekdays">
		{#each days.slice(0, 7) as { day, column }}
			<label col={column} class="subtle weekday" text={day.toLocaleString(undefined, { weekday: 'short' })} />
		{/each}
	</gridLayout>

	<gridLayout row="1" rows={Array(weekCount).fill('*').join(', ')} columns="*, *, *, *, *, *, *" onloaded={watchHeight}>
		{#each days as { day, row, column, occurrences } (day.toString())}
			{const isFull = $derived(occurrences.length > limit)}
			<stackLayout
				{row}
				col={column}
				class="cell"
				opacity={day.month == month.month ? 1 : 0.5}
				ontap={() => onday(day)}
				accessible
				accessibilityRole={AccessibilityRole.Button}
				accessibilityLabel={day.toLocaleString(undefined, { dateStyle: 'full' })}
			>
				<label class={day.equals(today) ? 'number today' : 'number'} text={String(day.day)} />
				{#if height}
					{#each occurrences.slice(0, isFull ? limit - 1 : limit) as { event, source } (source.id + event.start.epochMilliseconds)}
						<EventChip {event} small />
					{/each}
					{#if isFull}
						<label class="subtle more" text="+{occurrences.length - limit + 1}" />
					{/if}
				{/if}
			</stackLayout>
		{/each}
	</gridLayout>
</gridLayout>

<style>
	.weekdays {
		padding: 4 0;
	}

	.weekday {
		font-size: 12;
		text-align: center;
	}

	.cell {
		border-top-width: 1;
		border-right-width: 1;
		border-color: var(--bg-alt);
		padding-top: 2;
	}

	.number {
		width: 24;
		height: 24;
		border-radius: 12;
		font-size: 12;
		text-align: center;
		vertical-align: middle;
		horizontal-align: center;
		margin-bottom: 2;
	}

	.number.today {
		background-color: var(--fg-strong);
		color: var(--bg-normal);
		font-weight: bold;
	}

	.more {
		font-size: 10;
		padding: 0 4;
	}
</style>
