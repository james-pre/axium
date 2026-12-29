<script lang="ts">
	import type { StorageItemMetadata } from '@axium/storage/common';
	import { text } from '@james-pre/locales';
	import ItemRow from './ItemRow.svelte';
	import { store } from './store.svelte';

	const {
		refreshing,
		onrefresh,
		onopen,
		onmenu,
		...rest
	}: {
		refreshing: boolean;
		onrefresh(): void;
		onopen(item: StorageItemMetadata): void;
		onmenu(item: StorageItemMetadata): void;
		[key: string]: unknown;
	} = $props();

	const items = $derived(store.usage?.items ?? []);
</script>

<gridLayout {...rest}>
	<pullToRefresh {refreshing} {onrefresh}>
		<scrollView>
			<stackLayout class="rows">
				{#each items as item (item.id)}
					<ItemRow
						{item}
						showPath={store.preferences.full_path_in_special}
						ontap={() => onopen(item)}
						onlongPress={() => onmenu(item)}
					/>
				{/each}
				{#if store.usage && store.usage.fileCount > items.length}
					<label
						class="subtle more"
						text={text('page.files.usage.more_files', { count: Number(store.usage.fileCount) - items.length })}
					/>
				{/if}
			</stackLayout>
		</scrollView>
	</pullToRefresh>

	{#if !store.usage}
		<activityIndicator busy verticalAlignment="top" marginTop={32} />
	{:else if !items.length}
		<label class="subtle list-message" text={text('page.files.usage.empty')} textWrap verticalAlignment="top" />
	{/if}
</gridLayout>

<style>
	.rows {
		padding: 4 0 24 0;
	}

	.more {
		padding: 12 20;
	}
</style>
