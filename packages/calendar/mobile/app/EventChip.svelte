<!--
	@component
	An event as one line, for all-day events and months.
-->

<script lang="ts">
	import type { ZonedEvent } from '@axium/calendar/common';
	import { backgroundColor, textColor } from '@axium/mobile/color';
	import { text } from '@james-pre/locales';
	import { answerStyle, eventColor } from './store.svelte';

	const {
		event,
		small = false,
		...rest
	}: {
		event: ZonedEvent;
		small?: boolean;
		[key: string]: unknown;
	} = $props();

	const color = $derived(eventColor(event));
</script>

<label
	{...rest}
	class={small ? 'EventChip small' : 'EventChip'}
	style="background-color: {backgroundColor(color)}; color: {textColor(color)}; {answerStyle(event)}"
	text={event.summary || text('calendar.mobile.untitled')}
/>

<style>
	.EventChip {
		font-size: 12;
		border-radius: 4;
		padding: 2 5;
		margin: 1;
	}

	.EventChip.small {
		font-size: 10;
		padding: 1 3;
		border-radius: 3;
	}
</style>
