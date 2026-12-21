<!--
	@component
	Destinations at the bottom of the screen. The screen's layout needs `androidOverflowEdge="bottom"` so the bar reaches behind the system navigation bar.
-->

<script lang="ts" generics="Destination extends string">
	import type { IconData } from '@axium/mobile/icons';
	import Icon from './Icon.svelte';

	const {
		destinations,
		selected,
		onselect,
		...rest
	}: {
		destinations: { id: Destination; icon: IconData; label: string }[];
		selected: Destination;
		/** Runs when a destination is tapped, including the selected one */
		onselect(id: Destination): void;
		[key: string]: unknown;
	} = $props();
</script>

<gridLayout rows="auto" columns={destinations.map(() => '*').join(', ')} class="NavigationBar" {...rest}>
	{#each destinations as destination, index (destination.id)}
		<stackLayout
			col={index}
			class={destination.id == selected ? 'destination selected' : 'destination'}
			ontap={() => onselect(destination.id)}
		>
			<gridLayout class="indicator" horizontalAlignment="center">
				<Icon icon={destination.icon} size={20} class={destination.id == selected ? 'accent' : ''} horizontalAlignment="center" />
			</gridLayout>
			<label text={destination.label} horizontalAlignment="center" />
		</stackLayout>
	{/each}
</gridLayout>

<style>
	.NavigationBar {
		background-color: var(--bg-alt);
		border-top-width: 1;
		border-top-color: var(--border-alt-color);
		padding: 8 4 12 4;
	}

	.destination {
		opacity: 0.69;
		font-size: 12;
	}

	.destination.selected {
		opacity: 1;
		color: var(--fg-accent);
	}

	.indicator {
		padding: 4 20;
		border-radius: 16;
		margin-bottom: 4;
	}

	.selected .indicator {
		background-color: var(--bg-accent);
	}
</style>
