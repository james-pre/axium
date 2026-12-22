<script lang="ts">
	import type { EventInitProp } from '@axium/calendar/client';
	import { presetKinds, presetText, recurrenceKind, recurrencePresets, type PresetKind } from '@axium/calendar/client/recurrence';
	import { text } from '@axium/client';
	import RecurrenceDialog from './RecurrenceDialog.svelte';

	let { eventInit = $bindable() }: { eventInit: EventInitProp } = $props();

	const kind = $derived(recurrenceKind(eventInit.recurrence, eventInit.start));

	let dialog = $state<HTMLDialogElement>();
</script>

<select
	value={kind}
	onchange={e => {
		const { value } = e.currentTarget;
		if (value === 'custom') {
			e.currentTarget.value = kind; // to prevent "Custom..." being shown when dialog cancelled
			dialog?.showModal();
		} else eventInit.recurrence = recurrencePresets(eventInit.start)[value as PresetKind];
	}}
>
	{#each presetKinds as preset}
		<option value={preset}>{presetText(preset, eventInit.start)}</option>
	{/each}
	<option value="custom">
		{text('event_init.recurrence.custom')}
	</option>
</select>

<RecurrenceDialog bind:dialog bind:eventInit />
