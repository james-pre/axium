<!--
	@component
	Offers to keep the account's objects on the phone, until the user dismisses it.
-->

<script lang="ts">
	import type { SyncStore } from '@axium/client/sync';
	import type { DeviceSync } from '@axium/mobile/deviceSync.svelte';
	import { attempt } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { ApplicationSettings } from '@nativescript/core';

	const {
		deviceSync,
		sync,
		title,
		hint,
		...rest
	}: { deviceSync: DeviceSync; sync: SyncStore; title: string; hint: string; [key: string]: unknown } = $props();

	const dismissedKey = 'device_sync.offer_dismissed';

	let dismissed = $state(ApplicationSettings.getBoolean(dismissedKey, false));

	function dismiss(): void {
		dismissed = true;
		ApplicationSettings.setBoolean(dismissedKey, true);
	}
</script>

{#if !deviceSync.enabled && !dismissed}
	<stackLayout class="card" {...rest}>
		<label class="offer-title" text={title} textWrap />
		<label class="subtle" text={hint} textWrap />
		<gridLayout rows="auto" columns="*, auto, auto" class="offer-actions">
			<button col="1" class="secondary" text={text('mobile.device_sync.not_now')} ontap={dismiss} />
			<button col="2" text={text('mobile.device_sync.turn_on')} ontap={() => attempt(() => deviceSync.enable(sync))} />
		</gridLayout>
	</stackLayout>
{/if}

<style>
	.offer-title {
		font-weight: bold;
		color: var(--fg-strong);
		margin-bottom: 4;
	}

	.offer-actions {
		margin-top: 12;
	}

	.offer-actions > Button {
		margin-left: 8;
		padding: 8 16;
	}
</style>
