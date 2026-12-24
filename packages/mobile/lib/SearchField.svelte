<script lang="ts">
	import magnifyingGlass from '@axium/mobile/icons/magnifying-glass';
	import xmark from '@axium/mobile/icons/xmark';
	import type { EventData, View } from '@nativescript/core';
	import Icon from './Icon.svelte';

	let { value = $bindable(''), hint, ...rest }: { value?: string; hint: string; [key: string]: unknown } = $props();

	/** Keeps Android from focusing the text field when something else loses focus. */
	function takeFocus(event: EventData): void {
		((event.object as View).android as android.view.View).setFocusableInTouchMode(true);
	}
</script>

<gridLayout rows="auto" columns="auto, *, auto" class="SearchField" onloaded={takeFocus} {...rest}>
	<Icon col="0" icon={magnifyingGlass} size={16} class="subtle" verticalAlignment="middle" />
	<textField col="1" class="plain" bind:text={value} {hint} autocorrect={false} autocapitalizationType="none" returnKeyType="search" />
	{#if value}
		<gridLayout col="2" class="clear" ontap={() => (value = '')}>
			<Icon icon={xmark} size={14} verticalAlignment="middle" />
		</gridLayout>
	{/if}
</gridLayout>

<style>
	.SearchField {
		background-color: var(--bg-alt);
		border-width: 1;
		border-color: var(--border-alt-color);
		border-radius: 24;
		padding: 2 16;
	}

	.clear {
		padding: 8;
	}
</style>
