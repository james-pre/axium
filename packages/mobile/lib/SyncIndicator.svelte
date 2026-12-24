<script lang="ts">
	import type { SyncStatus, SyncStore } from '@axium/client/sync';
	import type { IconData } from '@axium/mobile/icons';
	import cloudArrowDown from '@axium/mobile/icons/regular/cloud-arrow-down';
	import cloudArrowUp from '@axium/mobile/icons/regular/cloud-arrow-up';
	import cloudCheck from '@axium/mobile/icons/regular/cloud-check';
	import cloudSlash from '@axium/mobile/icons/regular/cloud-slash';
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
		synced: cloudCheck,
		offline: cloudSlash,
		downloading: cloudArrowDown,
		uploading: cloudArrowUp,
	} satisfies Record<SyncStatus, IconData>;

	let status = $state(store.status),
		pending = $state(store.pendingCount);
	onDestroy(store.onStatus(next => (status = next)));
	onDestroy(store.onChange(() => (pending = store.pendingCount)));
</script>

<gridLayout rows="auto" columns="auto, auto" class="SyncIndicator" {...rest} ontap={() => attempt(refresh)}>
	{#if status == 'offline' && pending}
		<label col="0" class="subtle pending" text={String(pending)} verticalAlignment="middle" />
	{/if}
	<Icon col="1" icon={icons[status]} size={20} class={status == 'offline' ? 'subtle' : ''} />
</gridLayout>

<style>
	.SyncIndicator {
		padding: 8 12;
	}

	.pending {
		margin-right: 6;
	}
</style>
