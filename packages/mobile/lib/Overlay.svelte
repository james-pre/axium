<!--
	@component
	Covers the page with content under a bar that has a back button, which pressing back also uses, above the keyboard and system navigation bar.
-->

<script lang="ts">
	import type { IconData } from '@axium/mobile/icons';
	import arrowLeft from '@axium/mobile/icons/arrow-left';
	import { attempt, onBack } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import type { EventData, View } from '@nativescript/core';
	import { onDestroy, type Snippet } from 'svelte';
	import IconButton from './IconButton.svelte';

	const {
		title = '',
		icon = arrowLeft,
		onclose,
		actions,
		children,
		...rest
	}: {
		title?: string;
		/** The back button's icon */
		icon?: IconData;
		onclose(): unknown;
		/** Shown at the end of the bar */
		actions?: Snippet;
		children: Snippet;
		[key: string]: unknown;
	} = $props();

	/** Keeps touches from reaching the views behind the overlay, and Android from focusing its first text field when something else loses focus. */
	function captureInput(event: EventData): void {
		const view = (event.object as View).android as android.view.View;
		view.setClickable(true);
		view.setFocusableInTouchMode(true);
	}

	onDestroy(
		onBack(() => {
			void attempt(onclose);
			return true;
		})
	);
</script>

<gridLayout rows="auto, *" class="Overlay" androidOverflowEdge="none" onloaded={captureInput} {...rest}>
	<gridLayout row="0" columns="auto, *, auto" class="bar">
		<IconButton col="0" {icon} label={text('mobile.back')} ontap={onclose} />
		<label col="1" class="name" text={title} verticalAlignment="middle" />
		<stackLayout col="2" orientation="horizontal">
			{@render actions?.()}
		</stackLayout>
	</gridLayout>
	<gridLayout row="1">
		{@render children()}
	</gridLayout>
</gridLayout>

<style>
	.Overlay {
		background-color: var(--bg-normal);
	}

	.bar {
		padding: 4 8;
	}

	.name {
		font-size: 18;
		color: var(--fg-strong);
	}
</style>
