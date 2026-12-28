<script lang="ts">
	import type { IconName } from '@axium/client/icons';
	import type { SyncStatus, SyncStore } from '@axium/client/sync';
	import { attempt } from '@axium/mobile/ui';
	import { onDestroy } from 'svelte';
	import Icon from './Icon.svelte';

	const {
		store,
		refresh = () => store.pull(),
		...rest
	}: {
		store: SyncStore;
		/** Runs when tapped, which pulls by default */
		refresh?(): unknown;
		[key: string]: unknown;
	} = $props();

	const icons = {
		synced: 'regular/cloud-check',
		offline: 'regular/cloud-slash',
		downloading: 'regular/cloud-arrow-down',
		uploading: 'regular/cloud-arrow-up',
	} satisfies Record<SyncStatus, IconName>;

	let status = $state(store.status),
		pending = $state(store.pendingCount);
	onDestroy(store.onStatus(next => (status = next)));
	onDestroy(store.onChange(() => (pending = store.pendingCount)));
</script>

<gridLayout rows="auto" columns="auto, auto" class="SyncIndicator" {...rest} ontap={() => attempt(refresh)}>
	{#if status == 'offline' && pending}
		<label col="0" class="subtle pending" text={String(pending)} verticalAlignment="middle" />
	{/if}
	<Icon col="1" i={icons[status]} size={20} class={status == 'offline' ? 'subtle' : ''} />
</gridLayout>

<style>
	.SyncIndicator {
		padding: 8 12;
	}

	.pending {
		margin-right: 6;
	}
</style>
