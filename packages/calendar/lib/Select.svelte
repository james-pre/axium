<script lang="ts">
	import { startOfWeek, weekNumber, weekdays } from '@axium/calendar/common';
	import { Icon } from '@axium/client/components';

	let {
		weekStart = $bindable(),
		today,
		firstDay,
	}: {
		/** The first day of the selected week */
		weekStart: Temporal.PlainDate;
		today: Temporal.PlainDate;
		/** From 1 (Monday) to 7 (Sunday) */
		firstDay: number;
	} = $props();

	let view = $derived(weekStart.toPlainYearMonth());

	const days = $derived(weekdays(firstDay));
	const weekEnd = $derived(weekStart.add({ weeks: 1 }));
	const todayWeek = $derived(startOfWeek(today, firstDay));

	/** The first day of each week shown for `view`, which may start in the month before */
	const weeks = $derived.by(() => {
		const first = startOfWeek(view.toPlainDate({ day: 1 }), firstDay);
		const last = view.toPlainDate({ day: view.daysInMonth });
		const starts: Temporal.PlainDate[] = [];
		for (let week = first; Temporal.PlainDate.compare(week, last) <= 0; week = week.add({ weeks: 1 })) starts.push(week);
		return starts;
	});

	function inSelectedWeek(date: Temporal.PlainDate): boolean {
		return Temporal.PlainDate.compare(date, weekStart) >= 0 && Temporal.PlainDate.compare(date, weekEnd) < 0;
	}
</script>

<div class="CalendarSelect">
	<div class="bar">
		<span class="label">{view.toPlainDate({ day: 1 }).toLocaleString(undefined, { month: 'long', year: 'numeric' })}</span>
		<button style:display="contents" onclick={() => (view = view.subtract({ months: 1 }))}><Icon i="chevron-left" /></button>
		<button style:display="contents" onclick={() => (view = view.add({ months: 1 }))}><Icon i="chevron-right" /></button>
	</div>

	<div class="month-grid">
		<div></div>
		{#each days as { narrow, short, dayOfWeek }}
			<div class={['d-of-w', today.dayOfWeek == dayOfWeek && 'current']} title={short}>{narrow}</div>
		{/each}

		{#each weeks as week (week.toString())}
			<div class={['w-of-y', week.equals(todayWeek) && 'current']}>{weekNumber(week)}</div>
			{#each { length: 7 }, i}
				{const date = week.add({ days: i })}
				<button
					class={[
						'reset',
						'grid-day',
						date.month != view.month && 'outside',
						date.equals(today) && 'today',
						inSelectedWeek(date) && 'selected',
					]}
					onclick={() => (weekStart = startOfWeek(date, firstDay))}
				>
					{date.day}
				</button>
			{/each}
		{/each}
	</div>
</div>

<style>
	.CalendarSelect {
		display: flex;
		flex-direction: column;
	}

	.bar {
		display: grid;
		gap: 1em;
		grid-template-columns: 1fr 1em 1em;
		align-items: center;
		padding-bottom: 1em;
		font-weight: bold;
	}

	.month-grid {
		display: grid;
		grid-template-columns: repeat(8, 1.5em);
		grid-auto-rows: 1.5em;
		gap: 0.25em;

		> * {
			user-select: none;
			padding: 0.25em;
			width: 1.5em;
			height: 1.5em;
			display: inline-flex;
			text-align: center;
			align-items: center;
			justify-content: center;
		}

		.grid-day {
			border-radius: 0.25em;
			cursor: pointer;

			&:hover {
				background-color: var(--bg-accent);
			}

			&.outside {
				opacity: 0.5;
			}

			&.today {
				border: var(--border-accent);
			}

			&.selected {
				color: var(--fg-accent);
			}
		}

		.d-of-w,
		.w-of-y {
			font-weight: bold;
			&.current {
				color: var(--fg-strong);
			}
		}
	}

	@media (width < 700px) {
		.CalendarSelect {
			width: 100%;
		}

		.month-grid {
			width: 100%;
			grid-template-columns: repeat(8, minmax(0, 1fr));
			grid-auto-rows: auto;
		}

		.month-grid > * {
			width: 100%;
			aspect-ratio: 1;
			height: auto;
			min-width: 0;
		}
	}
</style>
