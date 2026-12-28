<script lang="ts">
	import { text } from '@axium/client';
	import { Audio, Icon, Popover, Video } from '@axium/client/components';
	import type { IconName } from '@axium/client/icons';
	import { toast } from '@axium/client/toast';
	import type { AccessControllable } from '@axium/core';
	import { downloadItem, downloadItemStream, updateItemMetadata } from '@axium/storage/client';
	import { openersFor, previews } from '@axium/storage/client/3rd-party';
	import { _downloadItem, copyShortURL } from '@axium/storage/client/frontend';
	import { contentPath, type StorageItemMetadata } from '@axium/storage/common';
	import '@axium/storage/polyfills';
	import './Preview.css';
	import RenameDialog from './RenameDialog.svelte';

	const {
		item,
		shareDialog,
		previewDialog,
		onDelete = () => {},
		noTopBar,
	}: {
		item: StorageItemMetadata & AccessControllable;
		shareDialog?: HTMLDialogElement;
		previewDialog?: HTMLDialogElement;
		onDelete?(): unknown;
		/** Set when the preview is displayed for an item not inside a directory (e.g. when sharing links to files) */
		noTopBar?: boolean;
	} = $props();

	const itemOpeners = openersFor(item.type);

	let dialogs = $state<Record<string, HTMLDialogElement>>({});

	const dataURL = $derived(contentPath(item.id));
</script>

{#snippet action(name: string, icon: IconName)}
	<span class="icon-text preview-action" onclick={() => dialogs[name].showModal()}>
		<Icon i={icon} />
	</span>
{/snippet}

{#if !noTopBar}
	<div class="preview-top-bar">
		<div class="title">{item.name}</div>

		{#if itemOpeners.length == 1}
			{const [opener] = $derived(itemOpeners)}
			<a class="openers" href={opener.openURL(item)} target="_blank">
				<span>{text('storage.Preview.open_with')} {opener.name}</span>
			</a>
		{:else if itemOpeners.length}
			{const [first, ...others] = $derived(itemOpeners)}
			<div class="openers">
				<span>{text('storage.Preview.open_with')} <a href={first.openURL(item)} target="_blank">{first.name}</a></span>
				{#if others.length}
					<Popover>
						{#snippet toggle()}
							<Icon i="caret-down" />
						{/snippet}
						{#each others as opener}
							<a href={opener.openURL(item)} target="_blank">{opener.name}</a>
						{/each}
					</Popover>
				{/if}
			</div>
		{/if}
		<div class="actions">
			{@render action('rename', 'pencil')}
			{#if shareDialog}
				<span class="icon-text preview-action" onclick={() => shareDialog.showModal()}>
					<Icon i="user-group" />
				</span>
			{/if}
			<span class="icon-text preview-action" onclick={() => _downloadItem(item)}>
				<Icon i="download" />
			</span>
			<span class="icon-text preview-action" onclick={() => copyShortURL(item.id)}>
				<Icon i="link-horizontal" />
			</span>
			<span
				class="icon-text preview-action"
				onclick={async () => {
					try {
						if (!item) throw text('storage.generic.no_item');
						await updateItemMetadata(item.id, { trash: true });
						onDelete();
						toast('success', text('storage.generic.trash_success'));
					} catch (e) {
						toast('error', e);
					}
				}}
			>
				<Icon i="trash" />
			</span>
			{#if previewDialog}
				<span class="icon-text preview-action mobile-hide" onclick={() => previewDialog.close()}>
					<Icon i="xmark" --size="20px" />
				</span>
			{/if}
		</div>
	</div>
{/if}

{#snippet loading()}
	<div class="preview-center">
		<Icon i="cloud-arrow-down" --size="50px" />
		<span>{text('storage.Preview.loading')}</span>
	</div>
{/snippet}

<div class={['preview-content', noTopBar && 'no-top-bar']}>
	{#if item.type.startsWith('image/')}
		<img src={dataURL} alt={item.name} />
	{:else if item.type.startsWith('audio/')}
		<Audio src={dataURL} {...item} metadataSource={downloadItemStream(item.id)} cover />
	{:else if item.type.startsWith('video/')}
		<Video src={dataURL} {...item} />
	{:else if item.type == 'application/pdf'}
		<object data={dataURL} type="application/pdf" width="100%" height="100%">
			<embed src={dataURL} type="application/pdf" width="100%" height="100%" />
			<a href={dataURL} download={item.name}>{text('storage.Preview.pdf_fallback_download')}</a>
		</object>
	{:else if item.type.startsWith('text/')}
		{#await downloadItem(item.id).then(b => b.text())}
			{@render loading()}
		{:then content}
			<pre class="full-fill preview-text">{content}</pre>
		{:catch}
			<div class="preview-center">
				<Icon i="cloud-exclamation" --size="50px" />
				<span>{text('storage.Preview.error_loading')}</span>
			</div>
		{/await}
	{:else if previews.has(item.type)}
		{@render previews.get(item.type)!(item)}
	{:else}
		<div class="preview-center">
			<Icon i="eye-slash" --size="50px" />
			<span>{text('storage.Preview.preview_unavailable')}</span>
		</div>
	{/if}
</div>

<RenameDialog bind:dialog={dialogs.rename} {item} />
