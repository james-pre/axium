<script lang="ts">
	import Icon from '@axium/mobile/components/Icon';
	import Sheet from '@axium/mobile/components/Sheet';
	import { iconForMime } from '@axium/mobile/icons';
	import chevronRight from '@axium/mobile/icons/chevron-right';
	import type { StorageItemMetadata } from '@axium/storage/common';
	import { text } from '@james-pre/locales';
	import { closeModal } from '@nativescript-community/svelte-native';
	import { parentsOf, store } from './store.svelte';

	const {
		title,
		submitText,
		userId,
		item,
	}: {
		title: string;
		submitText: string;
		/** Whose folders to show */
		userId: string;
		/** An item to move, which can't be moved into itself */
		item?: StorageItemMetadata;
	} = $props();

	let folder = $state<StorageItemMetadata | null>(store.items.find(other => other.id == item?.parentId) ?? null);

	const folders = $derived(
		store.items
			.filter(
				other =>
					other.type == 'inode/directory' &&
					!other.trashedAt &&
					other.id != item?.id &&
					other.userId == userId &&
					other.parentId == (folder?.id ?? null)
			)
			.toSorted((first, second) => first.name.localeCompare(second.name))
	);
	const path = $derived(folder ? [...parentsOf(folder), folder] : []);
</script>

<Sheet>
	<stackLayout class="FolderPicker">
		<label class="title" text={title} />

		<scrollView orientation="horizontal" scrollBarIndicatorVisible={false}>
			<stackLayout orientation="horizontal" class="path">
				<label text="~" class={folder ? 'crumb' : 'crumb current'} ontap={() => (folder = null)} />
				{#each path as crumb (crumb.id)}
					<label text="/" class="separator" />
					<label text={crumb.name} class={crumb.id == folder?.id ? 'crumb current' : 'crumb'} ontap={() => (folder = crumb)} />
				{/each}
			</stackLayout>
		</scrollView>

		<scrollView height={Math.min(Math.max(folders.length, 1) * 52, 312)}>
			<stackLayout>
				{#each folders as child (child.id)}
					<gridLayout columns="auto, *, auto" class="folder" ontap={() => (folder = child)}>
						<Icon col="0" icon={iconForMime(child.type)} size={18} class="accent" verticalAlignment="middle" />
						<label col="1" text={child.name} verticalAlignment="middle" />
						<Icon col="2" icon={chevronRight} size={14} verticalAlignment="middle" />
					</gridLayout>
				{:else}
					<label class="subtle empty" text={text('storage.mobile.no_folders')} />
				{/each}
			</stackLayout>
		</scrollView>

		<gridLayout rows="auto" columns="*, auto, auto" class="actions">
			<button col="1" class="secondary" text={text('generic.cancel')} ontap={() => closeModal(undefined)} />
			<button col="2" text={submitText} ontap={() => closeModal(folder?.id ?? null)} />
		</gridLayout>
	</stackLayout>
</Sheet>

<style>
	.FolderPicker {
		padding: 0 8;
	}

	.title {
		font-size: 18;
		margin-bottom: 8;
	}

	.path {
		padding-bottom: 8;
	}

	.crumb {
		color: var(--fg-accent);
	}

	.crumb.current {
		color: var(--fg-strong);
		font-weight: bold;
	}

	.separator {
		margin: 0 6;
		opacity: 0.69;
	}

	.folder {
		height: 52;
	}

	.folder > Label {
		margin-left: 16;
	}

	.empty {
		padding: 16 0;
	}

	.actions {
		margin-top: 12;
	}

	.actions > Button {
		margin-left: 8;
	}
</style>
