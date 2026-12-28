<script lang="ts">
	import type { IconName } from '@axium/client/icons';
	import { attempt } from '@axium/mobile/ui';
	import { AccessibilityRole } from '@nativescript/core';
	import Icon from './Icon.svelte';

	const {
		icon,
		danger = false,
		ontap,
		...rest
	}: {
		icon: IconName;
		danger?: boolean;
		ontap(): unknown;
		[key: string]: unknown;
	} = $props();
</script>

<gridLayout
	class={danger ? 'FloatingButton danger' : 'FloatingButton'}
	horizontalAlignment="right"
	verticalAlignment="bottom"
	accessible
	accessibilityRole={AccessibilityRole.Button}
	{...rest}
	ontap={() => attempt(ontap)}
>
	<Icon i={icon} size={24} class={danger ? 'danger' : 'accent'} horizontalAlignment="center" verticalAlignment="middle" />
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

	.FloatingButton.danger {
		border-color: var(--border-error-color);
	}
</style>
