<!--
	@component
	Picks a color, from common ones or as hexadecimal.
-->

<script lang="ts">
	import { backgroundColor } from '@axium/mobile/color';
	import chevronDown from '@axium/mobile/icons/chevron-down';
	import { attempt } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { AccessibilityRole } from '@nativescript/core';
	import { showModal } from '@nativescript-community/svelte-native';
	import ColorSheet from './ColorSheet.svelte';
	import Icon from './Icon.svelte';

	let {
		value = $bindable(),
		defaultValue,
		...rest
	}: {
		/** An encoded color */
		value?: string | null;
		/** What to show without a value */
		defaultValue: string;
		[key: string]: unknown;
	} = $props();

	async function pick(): Promise<void> {
		const picked = await showModal<string | undefined, { value: string }>({
			page: ColorSheet,
			props: { value: value || defaultValue },
			fullscreen: false,
			animated: false,
		});
		if (picked) value = picked;
	}
</script>

<gridLayout
	{...rest}
	rows="auto"
	columns="auto, auto"
	class="Select"
	accessible
	accessibilityRole={AccessibilityRole.Button}
	accessibilityLabel={text('mobile.color.title')}
	ontap={() => attempt(pick)}
>
	<stackLayout col="0" class="color" style="background-color: {backgroundColor(value || defaultValue)}" />
	<Icon col="1" icon={chevronDown} size={14} verticalAlignment="middle" marginLeft={12} />
</gridLayout>

<style>
	.color {
		width: 22;
		height: 22;
		border-radius: 11;
	}
</style>
