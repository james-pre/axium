<script lang="ts">
	import Icon from '@axium/mobile/components/Icon';
	import alignLeft from '@axium/mobile/icons/align-left';
	import calendar from '@axium/mobile/icons/regular/calendar';
	import clock from '@axium/mobile/icons/regular/clock';
	import { pickDate, pickTime } from '@axium/mobile/ui';
	import { allDayDue } from '@axium/tasks/common';
	import { text } from '@james-pre/locales';
	import { closeModal } from '@nativescript-community/svelte-native';
	import type { TextField } from '@nativescript/core';

	let summary = $state(''),
		description = $state(''),
		showDescription = $state(false),
		date = $state<Temporal.PlainDate | null>(null),
		time = $state<Temporal.PlainTime | null>(null);

	const timeZone = Temporal.Now.timeZoneId();

	function save(): void {
		if (!summary.trim()) return;
		const due = !date ? null : time ? new Date(date.toZonedDateTime({ timeZone, plainTime: time }).epochMilliseconds) : allDayDue(date);
		closeModal({ summary: summary.trim(), description: description.trim() || null, due, dueAllDay: !time });
	}

	async function chooseDue(): Promise<void> {
		date = (await pickDate(date ?? undefined)) ?? date;
	}

	async function chooseTime(): Promise<void> {
		const picked = await pickTime(time ?? undefined);
		if (!picked) return;
		time = picked;
		date ??= Temporal.Now.plainDateISO(timeZone);
	}

	function focus(field: TextField): void {
		setTimeout(() => field.focus(), 150);
	}
</script>

<stackLayout class="NewTask" verticalAlignment="top">
	<textField
		class="plain"
		bind:text={summary}
		hint={text('tasks.new_task')}
		returnKeyType="done"
		onreturnPress={save}
		onloaded={event => focus(event.object)}
	/>
	{#if showDescription}
		<textField
			class="plain"
			bind:text={description}
			hint={text('tasks.mobile.details_hint')}
			onloaded={event => focus(event.object)}
		/>
	{/if}
	<gridLayout rows="auto" columns="auto, auto, auto, *, auto" class="actions">
		<gridLayout col="0" class="action" ontap={() => (showDescription = true)}>
			<Icon icon={alignLeft} size={20} class={showDescription ? 'accent' : ''} />
		</gridLayout>
		<gridLayout col="1" class="action" ontap={chooseDue}>
			<Icon icon={calendar} size={20} class={date ? 'accent' : ''} />
		</gridLayout>
		<gridLayout col="2" class="action" ontap={chooseTime}>
			<Icon icon={clock} size={20} class={time ? 'accent' : ''} />
		</gridLayout>
		<label
			col="3"
			class="subtle"
			text={[
				date?.toLocaleString(undefined, { month: 'short', day: 'numeric' }),
				time?.toLocaleString(undefined, { timeStyle: 'short' }),
			]
				.filter(Boolean)
				.join(', ')}
			verticalAlignment="middle"
		/>
		<button col="4" text={text('tasks.mobile.save')} isEnabled={!!summary.trim()} ontap={save} />
	</gridLayout>
</stackLayout>

<style>
	.NewTask {
		background-color: var(--bg-menu);
		padding: 16;
		width: 340;
	}

	.actions {
		margin-top: 8;
	}

	.action {
		padding: 10;
	}
</style>
