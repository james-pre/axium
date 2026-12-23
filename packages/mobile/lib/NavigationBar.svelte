<!--
	@component
	Destinations at the bottom of the page, reaching behind the system navigation bar.
-->

<script lang="ts" generics="Destination extends string">
	import type { IconData } from '@axium/mobile/icons';
	import type { AndroidOverflowInsetData, EventData, Page, View } from '@nativescript/core';
	import { AccessibilityRole } from '@nativescript/core';
	import Icon from './Icon.svelte';

	const {
		destinations,
		selected,
		onselect,
		...rest
	}: {
		destinations: { id: Destination; icon: IconData; /** Read by screen readers */ label: string }[];
		selected: Destination;
		/** Runs when a destination is tapped, including the selected one */
		onselect(id: Destination): void;
		[key: string]: unknown;
	} = $props();

	/** Pads the page's content for the system bars, except at the bottom where this bar pads itself. */
	function padPage({ object, inset }: AndroidOverflowInsetData): void {
		if (!inset) return;
		const { style } = (object as Page).content;
		style.paddingLeft = { value: inset.left, unit: 'px' };
		style.paddingTop = { value: inset.top, unit: 'px' };
		style.paddingRight = { value: inset.right, unit: 'px' };
		inset.leftConsumed = inset.topConsumed = inset.rightConsumed = true;
	}

	function extendPage(event: EventData): void {
		const { page } = event.object as View;
		page.off('androidOverflowInset', padPage);
		page.on('androidOverflowInset', padPage);
		page.androidOverflowEdge = 'dont-apply';
	}
</script>

<gridLayout
	rows="auto"
	columns={destinations.map(() => '*').join(', ')}
	class="NavigationBar"
	androidOverflowEdge="none"
	onloaded={extendPage}
	{...rest}
>
	{#each destinations as destination, index (destination.id)}
		<gridLayout
			rows="auto"
			col={index}
			class={destination.id == selected ? 'destination selected' : 'destination'}
			accessible
			accessibilityRole={AccessibilityRole.Button}
			accessibilityLabel={destination.label}
			ontap={() => onselect(destination.id)}
		>
			<gridLayout rows="auto" class="indicator" horizontalAlignment="center">
				<Icon icon={destination.icon} size={22} class={destination.id == selected ? 'accent' : ''} horizontalAlignment="center" />
			</gridLayout>
		</gridLayout>
	{/each}
</gridLayout>

<style>
	.NavigationBar {
		background-color: var(--bg-alt);
		border-top-width: 1;
		border-top-color: var(--border-alt-color);
		padding: 4;
	}

	.destination {
		opacity: 0.69;
		padding: 8 0;
	}

	.destination.selected {
		opacity: 1;
	}

	.indicator {
		padding: 6 20;
		border-radius: 17;
	}

	.selected .indicator {
		background-color: var(--bg-accent);
	}
</style>
