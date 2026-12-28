<script lang="ts">
	import type { IconName } from '@axium/client/icons';
	import { attempt } from '@axium/mobile/ui';
	import { AccessibilityRole } from '@nativescript/core';
	import Icon from './Icon.svelte';

	const {
		icon,
		label,
		size = 20,
		ontap,
		class: className = '',
		...rest
	}: {
		icon: IconName;
		/** Read by screen readers */
		label: string;
		size?: number;
		ontap(): unknown;
		class?: string;
		[key: string]: unknown;
	} = $props();
</script>

<gridLayout
	verticalAlignment="middle"
	accessible
	accessibilityRole={AccessibilityRole.Button}
	accessibilityLabel={label}
	{...rest}
	class="IconButton"
	ontap={() => attempt(ontap)}
>
	<Icon i={icon} {size} class={className} />
</gridLayout>

<style>
	.IconButton {
		padding: 10 12;
	}
</style>
