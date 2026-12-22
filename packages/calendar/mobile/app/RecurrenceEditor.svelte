<!--
	@component
	Builds a recurrence rule that isn't one of the presets.
-->

<script lang="ts">
	import {
		buildRecurrence,
		defaultRecurrence,
		frequencies,
		frequencyKeys,
		parseRecurrence,
		type CustomRecurrence,
	} from '@axium/calendar/client/recurrence';
	import { firstDayOfWeek, weekDayOfMonth, weekdays, withOrdinalSuffix } from '@axium/calendar/common';
	import Icon from '@axium/mobile/components/Icon';
	import Overlay from '@axium/mobile/components/Overlay';
	import Select from '@axium/mobile/components/Select';
	import check from '@axium/mobile/icons/check';
	import { attempt, pickDate } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';

	const {
		recurrence,
		start,
		onsave,
		onclose,
	}: {
		recurrence?: string | null;
		/** When the event starts, which decides the days it can repeat on */
		start: Temporal.ZonedDateTime;
		onsave(recurrence: string): void;
		onclose(): void;
	} = $props();

	const initial: CustomRecurrence = (recurrence && parseRecurrence(recurrence, start)) || defaultRecurrence(start);

	let frequency = $state(initial.frequency),
		interval = $state(String(initial.interval)),
		days = $state(initial.weekdays),
		monthlyMode = $state(initial.monthlyMode),
		endType = $state(initial.end.type),
		endDate = $state.raw(initial.end.type == 'on' ? initial.end.date : start.toPlainDate().add({ months: 1 })),
		endCount = $state(String(initial.end.type == 'after' ? initial.end.count : 10));

	function whole(written: string): number {
		return Math.min(999, Math.max(1, Math.floor(Number(written)) || 1));
	}

	function toggle(day: number): void {
		if (!days.includes(day)) days = [...days, day];
		else if (days.length > 1) days = days.filter(other => other != day);
	}

	async function chooseEnd(): Promise<void> {
		const picked = await pickDate(endDate, { minimum: start.toPlainDate() });
		if (!picked) return;
		endDate = picked;
		endType = 'on';
	}

	function save(): void {
		const end: CustomRecurrence['end'] =
			endType == 'on'
				? { type: 'on', date: endDate }
				: endType == 'after'
					? { type: 'after', count: whole(endCount) }
					: { type: 'never' };
		onsave(buildRecurrence({ frequency, interval: whole(interval), weekdays: $state.snapshot(days), monthlyMode, end }, start));
	}
</script>

{#snippet choice(label: string, selected: boolean, action: () => unknown)}
	<gridLayout rows="auto" columns="32, *" class="choice" ontap={() => attempt(action)}>
		<gridLayout col="0" class={selected ? 'radio selected' : 'radio'} horizontalAlignment="left" verticalAlignment="middle">
			{#if selected}<Icon icon={check} size={12} horizontalAlignment="center" verticalAlignment="middle" />{/if}
		</gridLayout>
		<label col="1" text={label} verticalAlignment="middle" textWrap />
	</gridLayout>
{/snippet}

<Overlay title={text('RecurrenceDialog.title')} {onclose}>
	{#snippet actions()}
		<button class="save" text={text('RecurrenceDialog.confirm')} ontap={save} />
	{/snippet}

	<scrollView>
		<stackLayout class="RecurrenceEditor">
			<label class="heading" text={text('RecurrenceDialog.repeat_every')} />
			<gridLayout rows="auto" columns="80, *">
				<textField col="0" keyboardType="integer" maxLength={3} bind:text={interval} />
				<Select
					col="1"
					marginLeft={12}
					title={text('RecurrenceDialog.repeat_every')}
					options={frequencies.map(value => ({ value, label: text(`RecurrenceDialog.freq.${frequencyKeys[value]}`) }))}
					value={frequency}
					onchange={value => (frequency = value)}
				/>
			</gridLayout>

			{#if frequency == 'WEEKLY'}
				<label class="heading" text={text('RecurrenceDialog.on')} />
				<gridLayout rows="auto" columns="*, *, *, *, *, *, *">
					{#each weekdays(firstDayOfWeek()) as { dayOfWeek, narrow, short }, i}
						<label
							col={i}
							class={days.includes(dayOfWeek) ? 'weekday selected' : 'weekday'}
							text={narrow}
							accessibilityLabel={short}
							ontap={() => toggle(dayOfWeek)}
						/>
					{/each}
				</gridLayout>
			{:else if frequency == 'MONTHLY'}
				<label class="heading" text={text('RecurrenceDialog.on')} />
				{@render choice(
					text('RecurrenceDialog.monthly.on_day', { day: withOrdinalSuffix(start.day) }),
					monthlyMode == 'day',
					() => (monthlyMode = 'day')
				)}
				{@render choice(
					text('RecurrenceDialog.monthly.on_weekday', { day: weekDayOfMonth(start) }),
					monthlyMode == 'weekday',
					() => (monthlyMode = 'weekday')
				)}
			{/if}

			<label class="heading" text={text('RecurrenceDialog.end.label')} />
			{@render choice(text('RecurrenceDialog.end.never'), endType == 'never', () => (endType = 'never'))}
			{@render choice(
				`${text('RecurrenceDialog.end.on')} ${endDate.toLocaleString(undefined, { dateStyle: 'medium' })}`,
				endType == 'on',
				chooseEnd
			)}
			<gridLayout rows="auto" columns="auto, 80, *">
				<stackLayout col="0" marginRight={12} verticalAlignment="middle">
					{@render choice(text('RecurrenceDialog.end.after'), endType == 'after', () => (endType = 'after'))}
				</stackLayout>
				<textField col="1" keyboardType="integer" maxLength={3} bind:text={endCount} onfocus={() => (endType = 'after')} />
				<label col="2" marginLeft={12} text={text('RecurrenceDialog.end.occurrences')} verticalAlignment="middle" />
			</gridLayout>
		</stackLayout>
	</scrollView>
</Overlay>

<style>
	.RecurrenceEditor {
		padding: 8 20 48 20;
	}

	.heading {
		margin: 20 0 8 0;
	}

	.weekday {
		width: 40;
		height: 40;
		border-radius: 20;
		border-width: 1;
		border-color: var(--border-accent-color);
		text-align: center;
		vertical-align: middle;
		horizontal-align: center;
	}

	.weekday.selected {
		background-color: var(--fg-strong);
		color: var(--bg-normal);
	}

	.choice {
		padding: 12 0;
	}

	.radio {
		width: 20;
		height: 20;
		border-radius: 10;
		border-width: 1;
		border-color: var(--border-accent-color);
	}

	.radio.selected {
		background-color: var(--bg-accent);
		border-color: var(--fg-strong);
	}

	.save {
		padding: 8 16;
		margin: 0 8;
	}
</style>
