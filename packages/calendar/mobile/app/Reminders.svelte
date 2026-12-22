<!--
	@component
	Changes when the user is reminded of an event.
-->

<script lang="ts">
	import { EarlyReminders, Reminders } from '@axium/calendar/common';
	import { beforeDay, dayAndTime } from '@axium/calendar/reminders';
	import Icon from '@axium/mobile/components/Icon';
	import IconButton from '@axium/mobile/components/IconButton';
	import ZodInput from '@axium/mobile/components/ZodInput';
	import plus from '@axium/mobile/icons/plus';
	import trash from '@axium/mobile/icons/trash';
	import { attempt, pickTime } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';

	const {
		reminders,
		isAllDay,
		defaults,
		onchange,
	}: {
		/** Nothing to use the defaults */
		reminders?: Reminders | null;
		isAllDay: boolean;
		defaults: Reminders;
		onchange(reminders: Reminders | null): unknown;
	} = $props();

	const limit = 5;

	const shown = $derived(reminders ?? defaults);
	const form = $derived({ reminders: [...shown] });

	/** Keeps a change, unless a reminder isn't filled in or is too early. */
	function change(changed: unknown): void {
		const { data } = Reminders.nullable().safeParse(changed);
		if (data !== undefined) onchange(data);
	}

	async function changeTime(index: number, days: number, time: Temporal.PlainTime): Promise<void> {
		const picked = await pickTime(time);
		if (picked) change(shown.with(index, beforeDay(days, picked)));
	}
</script>

<stackLayout class={isAllDay ? '' : 'timed'}>
	{#if isAllDay}
		{#each shown as reminder, i}
			{const { days, time } = $derived(dayAndTime(reminder))}
			<gridLayout rows="auto" columns="64, auto, *, auto" class="reminder">
				<textField
					col="0"
					text={String(days)}
					keyboardType="integer"
					onblur={event => change(shown.with(i, beforeDay(Number(event.object.text) || 0, time)))}
				/>
				<label col="1" class="between" text={text('calendar.reminders.days_before_at')} verticalAlignment="middle" />
				<label
					col="2"
					class="time"
					text={time.toLocaleString(undefined, { timeStyle: 'short' })}
					ontap={() => attempt(() => changeTime(i, days, time))}
				/>
				<IconButton
					col="3"
					icon={trash}
					size={16}
					label={text('calendar.reminders.remove')}
					ontap={() => change(shown.filter((_, other) => other != i))}
				/>
			</gridLayout>
		{/each}
		{#if shown.length < limit}
			<gridLayout
				rows="auto"
				columns="auto"
				class="add"
				accessibilityLabel={text('calendar.reminders.add')}
				ontap={() => change([...shown, beforeDay(0, new Temporal.PlainTime(9))])}
			>
				<Icon icon={plus} size={16} />
			</gridLayout>
		{/if}
	{:else}
		<ZodInput
			rootValue={form}
			path="reminders"
			schema={EarlyReminders}
			label={text('calendar.reminders.title')}
			noLabel
			updateValue={(changed: typeof form) => change(changed.reminders)}
		/>
	{/if}
	{#if reminders}
		<label class="default" text={text('calendar.reminders.use_default')} ontap={() => change(null)} />
	{/if}
</stackLayout>

<style>
	.timed {
		margin-top: -8;
	}

	.reminder {
		margin-bottom: 8;
	}

	.between {
		margin: 0 8;
	}

	.time {
		padding: 12 16;
		border-width: 1;
		border-color: var(--border-accent-color);
		border-radius: 8;
	}

	.add {
		padding: 12 4;
	}

	.default {
		padding: 8 4;
		color: var(--fg-accent);
		font-size: 14;
	}
</style>
