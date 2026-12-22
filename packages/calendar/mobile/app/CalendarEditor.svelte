<script lang="ts">
	import { saveCalendar } from '@axium/calendar/client/sync';
	import type { Calendar } from '@axium/calendar/common';
	import type { SyncStore } from '@axium/client/sync';
	import ColorPicker from '@axium/mobile/components/ColorPicker';
	import Overlay from '@axium/mobile/components/Overlay';
	import xmark from '@axium/mobile/icons/xmark';
	import { attempt, focusField } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { calendarColor, currentUser } from './store.svelte';

	const {
		calendar,
		sync,
		onclose,
		...rest
	}: {
		/** The calendar to edit, or `null` for a new one */
		calendar: Calendar | null;
		sync: SyncStore;
		onclose(): void;
		[key: string]: unknown;
	} = $props();

	let name = $state(calendar?.name ?? ''),
		color = $state(calendar?.color ?? null),
		saving = $state(false);

	async function save(): Promise<void> {
		if (saving) return;
		saving = true;
		await attempt(async () => {
			if (!name.trim()) throw new Error(text('calendar.mobile.name_missing'));
			await saveCalendar(sync, currentUser().id, { name: name.trim(), color }, calendar ?? undefined);
			onclose();
		});
		saving = false;
	}
</script>

<Overlay title={text(calendar ? 'calendar.edit' : 'calendar.mobile.new_calendar')} icon={xmark} {onclose} {...rest}>
	{#snippet actions()}
		<button
			class="save"
			text={text(calendar ? 'calendar_init.submit_edit' : 'generic.create')}
			isEnabled={!saving}
			opacity={saving ? 0.5 : 1}
			ontap={save}
		/>
	{/snippet}

	<gridLayout rows="auto" columns="*, auto" class="CalendarEditor" verticalAlignment="top">
		<textField
			col="0"
			bind:text={name}
			hint={text('calendar_init.name')}
			autocapitalizationType="words"
			onloaded={focusField}
			onreturnPress={save}
		/>
		<ColorPicker col="1" marginLeft={8} bind:value={color} defaultValue={calendarColor({ name, color: null })} />
	</gridLayout>
</Overlay>

<style>
	.CalendarEditor {
		padding: 16 20;
	}

	.save {
		padding: 8 16;
		margin: 0 8;
	}
</style>
