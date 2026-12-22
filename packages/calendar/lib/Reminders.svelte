<!--
	@component
	Changes when the user is reminded of an event.
-->

<script lang="ts">
	import { EarlyReminders, Reminders } from '@axium/calendar/common';
	import { beforeDay, dayAndTime, reminderText } from '@axium/calendar/reminders';
	import { text } from '@axium/client';
	import { Icon, ZodInput } from '@axium/client/components';

	let {
		reminders = $bindable(),
		isAllDay,
		defaults,
		onchange,
	}: {
		/** Nothing to use the defaults */
		reminders?: Reminders | null;
		isAllDay: boolean;
		defaults: Reminders;
		onchange?(reminders: Reminders | null): unknown;
	} = $props();

	const limit = 5;

	const shown = $derived(reminders ?? defaults);
	const form = $derived({ reminders: [...shown] });

	/** Keeps a change, unless a reminder isn't filled in or is too early. */
	function change(changed: unknown): void {
		const { data } = Reminders.nullable().safeParse(changed);
		if (data === undefined) return;
		reminders = data;
		onchange?.(data);
	}
</script>

<div class="Reminders">
	{#if isAllDay}
		{#each shown as reminder, i}
			{const { days, time } = $derived(dayAndTime(reminder))}
			<div class="reminder">
				<input
					type="number"
					min="0"
					max="28"
					value={days}
					aria-label={reminderText(reminder, isAllDay)}
					onchange={e => change(shown.with(i, beforeDay(e.currentTarget.valueAsNumber || 0, time)))}
				/>
				<span>{text('calendar.reminders.days_before_at')}</span>
				<input
					type="time"
					value={time.toString({ smallestUnit: 'minute' })}
					onchange={e =>
						e.currentTarget.value && change(shown.with(i, beforeDay(days, Temporal.PlainTime.from(e.currentTarget.value))))}
				/>
				<button
					type="button"
					class="reset"
					aria-label={text('calendar.reminders.remove')}
					onclick={() => change(shown.filter((_, other) => other != i))}
				>
					<Icon i="trash" --size="16px" />
				</button>
			</div>
		{/each}
		{#if shown.length < limit}
			<button
				type="button"
				class="reset icon-text"
				aria-label={text('calendar.reminders.add')}
				onclick={() => change([...shown, beforeDay(0, new Temporal.PlainTime(9))])}
			>
				<Icon i="plus" --size="16px" />
			</button>
		{/if}
	{:else}
		<ZodInput
			rootValue={form}
			path="reminders"
			schema={EarlyReminders}
			noLabel
			updateValue={(changed: typeof form) => change(changed.reminders)}
		/>
	{/if}
	{#if reminders}
		<button type="button" class="reset icon-text" onclick={() => change(null)}>
			<Icon i="rotate-left" />
			<span>{text('calendar.reminders.use_default')}</span>
		</button>
	{/if}
</div>

<style>
	.Reminders {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.5em;
		flex: 1;
	}

	.reminder {
		display: flex;
		align-items: center;
		gap: 0.5em;

		input[type='number'] {
			width: 5em;
		}
	}
</style>
