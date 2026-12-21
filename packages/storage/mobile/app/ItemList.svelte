<script lang="ts">
	import type { StorageItemMetadata } from '@axium/storage/common';
	import ItemRow from './ItemRow.svelte';

	const {
		items,
		empty,
		showPath = false,
		refreshing,
		onrefresh,
		onopen,
		onmenu,
		...rest
	}: {
		items: StorageItemMetadata[];
		/** Shown when there are no items */
		empty: string;
		showPath?: boolean;
		refreshing: boolean;
		onrefresh(): void;
		onopen(item: StorageItemMetadata): void;
		onmenu(item: StorageItemMetadata): void;
		[key: string]: unknown;
	} = $props();
</script>

<gridLayout {...rest}>
	<pullToRefresh {refreshing} {onrefresh}>
		<scrollView>
			<stackLayout class="rows">
				{#each items as item (item.id)}
					<ItemRow {item} {showPath} ontap={() => onopen(item)} onlongPress={() => onmenu(item)} />
				{/each}
			</stackLayout>
		</scrollView>
	</pullToRefresh>

	{#if !items.length}
		<label class="subtle list-message" text={empty} textWrap verticalAlignment="top" />
	{/if}
</gridLayout>

<style>
	.rows {
		padding: 4 0 96 0;
	}
</style>
