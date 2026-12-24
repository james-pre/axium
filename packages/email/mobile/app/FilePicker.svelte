<!--
	@component
	Picks some of the user's files on the server.
-->

<script lang="ts">
	import { fetchAPI } from '@axium/client/requests';
	import Icon from '@axium/mobile/components/Icon';
	import LoadStatus from '@axium/mobile/components/LoadStatus';
	import Sheet from '@axium/mobile/components/Sheet';
	import { iconForMime } from '@axium/mobile/icons';
	import check from '@axium/mobile/icons/check';
	import { Loader } from '@axium/mobile/loader.svelte';
	import type { StorageItemMetadata } from '@axium/storage/common';
	import { text } from '@james-pre/locales';
	import { closeModal } from '@nativescript-community/svelte-native';
	import { SvelteSet } from 'svelte/reactivity';
	import { bytes } from 'utilium/format';

	const { userId }: { userId: string } = $props();

	let path = $state<{ id: string; name: string }[]>([]),
		items = $state.raw<StorageItemMetadata[]>([]);

	const selected = new SvelteSet<string>();
	const isFolder = (item: StorageItemMetadata) => item.type == 'inode/directory';

	const loader = new Loader(async () => {
		const folder = path.at(-1)?.id;
		const found = await (folder
			? fetchAPI('GET', 'storage/directory/:id', {}, folder)
			: fetchAPI('GET', 'users/:id/storage/root', {}, userId));
		if (path.at(-1)?.id != folder) return;
		items = found
			.filter(item => !item.trashedAt)
			.toSorted((first, second) => +isFolder(second) - +isFolder(first) || first.name.localeCompare(second.name));
	});

	function open(next: typeof path): void {
		path = next;
		items = [];
		void loader.run();
	}

	function choose(item: StorageItemMetadata): void {
		if (isFolder(item)) open([...path, { id: item.id, name: item.name }]);
		else if (!selected.delete(item.id)) selected.add(item.id);
	}

	void loader.run();
</script>

<Sheet>
	<stackLayout class="FilePicker">
		<scrollView orientation="horizontal" scrollBarIndicatorVisible={false}>
			<stackLayout orientation="horizontal" class="path">
				<label class={path.length ? 'crumb' : 'crumb current'} text={text('email.attach_from_files')} ontap={() => open([])} />
				{#each path as part, index (part.id)}
					<label text="/" class="separator" />
					<label
						class={index == path.length - 1 ? 'crumb current' : 'crumb'}
						text={part.name}
						ontap={() => open(path.slice(0, index + 1))}
					/>
				{/each}
			</stackLayout>
		</scrollView>

		<gridLayout height={360}>
			<scrollView>
				<stackLayout>
					{#each items as item (item.id)}
						<gridLayout columns="auto, *, auto" class="item" ontap={() => choose(item)}>
							<Icon col="0" icon={iconForMime(item.type)} size={18} class="accent" verticalAlignment="middle" />
							<label col="1" class="name" text={item.name} maxLines={1} verticalAlignment="middle" />
							{#if selected.has(item.id)}
								<Icon col="2" icon={check} size={16} class="accent" verticalAlignment="middle" />
							{:else if !isFolder(item)}
								<label col="2" class="subtle" text={bytes(item.size)} verticalAlignment="middle" />
							{/if}
						</gridLayout>
					{/each}
				</stackLayout>
			</scrollView>
			{#if loader.loading || loader.error}
				<LoadStatus error={loader.error} onretry={loader.run} />
			{:else if !items.length}
				<label class="subtle list-message" text={text('email.empty_folder')} verticalAlignment="top" />
			{/if}
		</gridLayout>

		<gridLayout rows="auto" columns="*, auto, auto" class="actions">
			<button col="1" class="secondary" text={text('generic.cancel')} ontap={() => closeModal(undefined)} />
			<button
				col="2"
				text={text('email.attach')}
				isEnabled={selected.size > 0}
				opacity={selected.size ? 1 : 0.5}
				ontap={() => closeModal([...selected])}
			/>
		</gridLayout>
	</stackLayout>
</Sheet>

<style>
	.FilePicker {
		padding: 0 8;
	}

	.path {
		padding: 4 0 8 0;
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

	.item {
		height: 48;
	}

	.name {
		margin: 0 16;
	}

	.actions {
		margin-top: 12;
	}

	.actions > Button {
		margin-left: 8;
	}
</style>
