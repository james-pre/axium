<script lang="ts">
	import { text } from '@axium/client';
	import { drag } from '@axium/client/attachments';
	import { syncObjects } from '@axium/client/reactive';
	import type { UserPublic } from '@axium/core';
	import { toastUpload, uploadEntries } from '@axium/storage/client/frontend';
	import type { StorageItemMetadata } from '@axium/storage/common';
	import { List } from '@axium/storage/components';
	import { folder } from './+layout.svelte';

	let {
		items = $bindable(),
		user,
		id,
	}: {
		items: StorageItemMetadata[];
		user?: UserPublic;
		id: string | null;
	} = $props();

	function onAdd(item: StorageItemMetadata, replaced?: string) {
		if (replaced) items = items.filter(existing => existing.id != replaced);
		if (!items.some(existing => existing.id == item.id)) items.push(item);
	}

	$effect(() => {
		folder.id = id || undefined;
		folder.onAdd = onAdd;
		return () => {
			if (onAdd === folder.onAdd) folder.onAdd = undefined;
		};
	});
</script>

<svelte:window
	onfocusout={syncObjects(() => items, {
		type: 'storage',
		filter: item => item.parentId == id && !item.trashedAt && (!!id || item.userId == user?.id),
	})}
/>

<div
	class="upload-zone"
	{@attach drag.uploadTarget(text('storage.Folder.drop_upload'), entries => toastUpload(uploadEntries(entries, id, onAdd)))}
>
	<List appMode enableDrag bind:items {user} folderId={id} />
</div>

<style>
	.upload-zone {
		min-height: 100%;

		:global(&.drag-over) {
			outline-offset: 2px;
			background-color: hsl(from var(--bg-elevated) h s l / 0.5);
		}
	}
</style>
