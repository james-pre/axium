<script lang="ts">
	import { importEvents, readEvents } from '@axium/calendar/client/import';
	import type { Calendar } from '@axium/calendar/common';
	import { text } from '@axium/client';
	import { FormDialog } from '@axium/client/components';
	import type { SyncStore } from '@axium/client/sync';
	import { toast } from '@axium/client/toast';

	const {
		sync,
		calendars,
		calendarId,
	}: {
		sync: SyncStore;
		/** The calendars events can be added to */
		calendars: Calendar[];
		/** The calendar that is chosen at first */
		calendarId?: string;
	} = $props();

	let files = $state<FileList>(),
		chosen = $state<string>();

	async function submit(): Promise<void> {
		const events = readEvents(sync, await files![0].text());
		if (!events.length) throw new Error(text('calendar.import.none'));
		await importEvents(sync, (chosen ?? calendarId)!, events);
		toast('success', text('calendar.import.done', { count: events.length }));
	}
</script>

<FormDialog id="event-import" clearOnCancel submitText={text('calendar.import.submit')} {submit}>
	<div>
		<label for="eventImport.file">{text('calendar.import.file')}</label>
		<input id="eventImport.file" type="file" accept=".ics,text/calendar" required bind:files />
	</div>
	<div>
		<label for="eventImport.calendar">{text('calendar.mobile.calendar')}</label>
		<select id="eventImport.calendar" required bind:value={() => chosen ?? calendarId, value => (chosen = value)}>
			{#each calendars as calendar (calendar.id)}
				<option value={calendar.id}>{calendar.name}</option>
			{/each}
		</select>
	</div>
</FormDialog>
