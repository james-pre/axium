<script lang="ts">
	import Icon from '@axium/mobile/components/Icon';
	import { iconForMime } from '@axium/mobile/icons';
	import type { StorageItemMetadata } from '@axium/storage/common';
	import { bytes } from 'utilium/format';
	import { parentsOf } from './store.svelte';

	const {
		item,
		showPath = false,
		ontap,
		onlongPress,
	}: {
		item: StorageItemMetadata;
		/** Shows the folders containing the item */
		showPath?: boolean;
		ontap(): void;
		onlongPress(): void;
	} = $props();

	const path = $derived(showPath ? parentsOf(item).map(parent => parent.name + ' / ') : []);
</script>

<gridLayout rows="auto, auto" columns="auto, *, auto" class="ItemRow" {ontap} {onlongPress}>
	<Icon row="0" rowSpan="2" col="0" icon={iconForMime(item.type)} size={22} class="accent" verticalAlignment="middle" marginRight={16} />
	<label row="0" col="1" colSpan="2" text={path.join('') + item.name} />
	<label row="1" col="1" class="subtle" text={item.modifiedAt.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })} />
	{#if item.type != 'inode/directory'}
		<label row="1" col="2" class="subtle" text={bytes(item.size)} />
	{/if}
</gridLayout>

<style>
	.ItemRow {
		padding: 10 20;
	}
</style>
