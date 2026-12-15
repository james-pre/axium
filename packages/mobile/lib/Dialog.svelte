<script lang="ts">
	import { modalWindow } from '@axium/mobile/ui';
	import type { EventData, View } from '@nativescript/core';
	import type { Snippet } from 'svelte';

	const { children }: { children: Snippet } = $props();

	/** Clears the modal window's own background, so only the dialog's rounded shape shows. */
	function setup(event: EventData): void {
		modalWindow(event.object as View)?.setBackgroundDrawable(
			new android.graphics.drawable.ColorDrawable(android.graphics.Color.TRANSPARENT)
		);
	}
</script>

<stackLayout class="Dialog" verticalAlignment="top" onloaded={setup}>
	{@render children()}
</stackLayout>

<style>
	.Dialog {
		background-color: var(--bg-menu);
		border-width: 1;
		border-color: var(--border-elevated-color);
		border-radius: 16;
		padding: 24;
		width: 320;
	}
</style>
