<script lang="ts">
	import { text } from '@axium/client';
	import { FormDialog } from '@axium/client/components';
	import { updateItemMetadata } from '@axium/storage/client';
	import type { StorageItemMetadata } from '@axium/storage/common';

	let { dialog = $bindable(), item }: { dialog?: HTMLDialogElement; item: StorageItemMetadata } = $props();
</script>

<FormDialog
	bind:dialog
	submitText={text('storage.generic.rename')}
	submit={async (data: { name: string }) => {
		await updateItemMetadata(item.id, data);
		item.name = data.name;
	}}
>
	<div>
		<label for="name">{text('storage.generic.name')}</label>
		<input name="name" type="text" required value={item.name} />
	</div>
</FormDialog>
