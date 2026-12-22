<script lang="ts">
	import type { View } from '@nativescript/core';

	const {
		min = 0,
		max,
		value,
		text,
		...rest
	}: {
		min?: number;
		/** Without this, only the text is shown */
		max?: number | false;
		value: number;
		text: string;
		[key: string]: unknown;
	} = $props();

	const height = 36;

	/** In device-independent pixels */
	let width = $state(0);

	const fraction = $derived(max ? Math.min(Math.max((value - min) / (max - min), 0), 1) : 0);
</script>

<gridLayout
	{...rest}
	class="NumberBar"
	{height}
	borderRadius={height / 2}
	onlayoutChanged={event => (width = (event.object as View).getActualSize().width)}
>
	{#if fraction}
		<gridLayout class="fill" width={Math.max(fraction * width, height)} borderRadius={height / 2} horizontalAlignment="left" />
	{/if}
	<label {text} verticalAlignment="middle" />
</gridLayout>

<style>
	.NumberBar {
		background-color: var(--bg-alt);
	}

	.fill {
		background-color: var(--border-strong-color);
	}

	label {
		margin: 0 16;
	}
</style>
