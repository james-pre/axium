<script lang="ts">
	import { fetchAPI, text } from '@axium/client';
	import { closeOnBackGesture } from '@axium/client/attachments';
	import { Icon } from '@axium/client/components';
	import { forMime } from '@axium/core/icons';
	import type { StorageItemMetadata } from '@axium/storage/common';
	import { bytes as formatBytes } from 'utilium/format';
	import { SvelteSet } from 'svelte/reactivity';

	const { userId, onpick, onclose }: { userId: string; onpick(items: string[]): unknown; onclose(): unknown } = $props();

	let path = $state<{ id: string; name: string }[]>([]);
	const selected = new SvelteSet<string>();

	const folder = $derived(path.at(-1));

	const items = $derived(
		(folder ? fetchAPI('GET', 'storage/directory/:id', {}, folder.id) : fetchAPI('GET', 'users/:id/storage/root', {}, userId)).then(
			items =>
				items
					.filter(item => !item.trashedAt)
					.toSorted((a, b) => Number(isFolder(b)) - Number(isFolder(a)) || a.name.localeCompare(b.name))
		)
	);

	function isFolder(item: StorageItemMetadata): boolean {
		return item.type == 'inode/directory';
	}

	function choose(item: StorageItemMetadata) {
		if (isFolder(item)) path.push({ id: item.id, name: item.name });
		else if (selected.has(item.id)) selected.delete(item.id);
		else selected.add(item.id);
	}

	function open(dialog: HTMLDialogElement) {
		dialog.showModal();
	}
</script>

<dialog {@attach open} {@attach closeOnBackGesture} {onclose}>
	<div class="path">
		<button type="button" class="reset" onclick={() => (path = [])}>{text('app_name.files')}</button>
		{#each path as part, i (part.id)}
			<Icon i="chevron-right" --size="12px" />
			<button type="button" class="reset" onclick={() => (path = path.slice(0, i + 1))}>{part.name}</button>
		{/each}
	</div>

	<div class="items">
		{#await items}
			<p class="subtle">{text('generic.loading')}</p>
		{:then items}
			{#each items as item (item.id)}
				<button
					type="button"
					class={['reset', 'item', selected.has(item.id) && 'selected']}
					aria-pressed={isFolder(item) ? undefined : selected.has(item.id)}
					onclick={() => choose(item)}
				>
					<Icon i={isFolder(item) ? 'folder' : forMime(item.type)} />
					<span class="name">{item.name}</span>
					{#if selected.has(item.id)}
						<Icon i="check" />
					{:else if !isFolder(item)}
						<span class="subtle">{formatBytes(item.size)}</span>
					{/if}
				</button>
			{:else}
				<p class="subtle">{text('email.empty_folder')}</p>
			{/each}
		{:catch error}
			<div class="error">{error.message ?? error}</div>
		{/await}
	</div>

	<div class="actions">
		<button type="button" onclick={onclose}>{text('generic.cancel')}</button>
		<button type="button" disabled={!selected.size} onclick={() => onpick([...selected])}>{text('email.attach')}</button>
	</div>
</dialog>

<style>
	dialog {
		width: min(32em, calc(100% - 2em));
		height: min(32em, 90dvh);

		&:open {
			display: flex;
			flex-direction: column;
			gap: 1em;
		}
	}

	.path {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5em;
		font-weight: bold;
	}

	.items {
		flex: 1;
		overflow-y: auto;
	}

	.item {
		display: flex;
		align-items: center;
		gap: 0.75em;
		width: 100%;
		padding: 0.5em 0.75em;
		border-radius: 0.5em;
		text-align: left;

		&:hover {
			background-color: var(--bg-alt);
		}

		&.selected {
			background-color: var(--bg-accent);
		}
	}

	.name {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.actions {
		display: flex;
		justify-content: space-between;
	}
</style>
