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

	let status = $state(store.status);
	onDestroy(store.onStatus(next => (status = next)));
</script>

<gridLayout class="SyncIndicator" {...rest} ontap={() => attempt(refresh)}>
	<Icon icon={icons[status]} size={20} class={status == 'offline' ? 'subtle' : ''} />
</gridLayout>

<style>
	.SyncIndicator {
		padding: 8 12;
	}
</style>
