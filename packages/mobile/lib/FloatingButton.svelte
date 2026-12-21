<script lang="ts">
	import type { IconData } from '@axium/mobile/icons';
	import { attempt } from '@axium/mobile/ui';
	import Icon from './Icon.svelte';

	const { icon, ontap, ...rest }: { icon: IconData; ontap(): unknown; [key: string]: unknown } = $props();
</script>

<gridLayout class="FloatingButton" horizontalAlignment="right" verticalAlignment="bottom" {...rest} ontap={() => attempt(ontap)}>
	<Icon {icon} size={24} class="accent" horizontalAlignment="center" verticalAlignment="middle" />
</gridLayout>

<style>
	.FloatingButton {
		width: 60;
		height: 60;
		border-radius: 18;
		margin: 24;
		background-color: var(--bg-alt);
		border-width: 1;
		border-color: var(--border-accent-color);
	}
</style>
