<!--
	@component
	Turns keeping the account's objects on the phone on or off, and lists changes made there that couldn't be saved.
-->

<script lang="ts">
	import type { SyncStore } from '@axium/client/sync';
	import type { DeviceSync } from '@axium/mobile/deviceSync.svelte';
	import { attempt } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';

	const { deviceSync, sync, title, hint }: { deviceSync: DeviceSync; sync: SyncStore; title: string; hint: string } = $props();

	let changing = $state(false);

	async function setEnabled(enabled: boolean): Promise<void> {
		if (changing || enabled == deviceSync.enabled) return;
		changing = true;
		await attempt(() => (enabled ? deviceSync.enable(sync) : deviceSync.disable(sync)));
		deviceSync.refresh();
		changing = false;
	}
</script>

<stackLayout>
	<label class="heading device-heading" text={text('mobile.device_sync.heading')} />
	<gridLayout rows="auto, auto" columns="*, auto" class="setting">
		<label row="0" col="0" text={title} textWrap verticalAlignment="middle" />
		<label row="1" col="0" class="subtle" text={hint} textWrap />
		<!-- made again after a change, so a refused one shows the switch as it was -->
		{#key changing}
			<switch
				rowSpan="2"
				col="1"
				marginLeft={16}
				verticalAlignment="middle"
				checked={deviceSync.enabled}
				isEnabled={!changing}
				oncheckedChange={event => void setEnabled(event.value)}
			/>
		{/key}
	</gridLayout>
	{#if deviceSync.issues.length}
		<label class="error issue" text={text('mobile.device_sync.issues')} textWrap />
		{#each deviceSync.issues as issue}
			<label class="subtle issue" text={issue} textWrap />
		{/each}
	{/if}
</stackLayout>

<style>
	.device-heading {
		margin: 8 20 4 20;
	}

	.setting {
		padding: 14 20;
	}

	.issue {
		margin: 0 20 8 20;
	}
</style>
