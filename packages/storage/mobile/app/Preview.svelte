<script lang="ts">
	import { prefix } from '@axium/client/requests';
	import type { AccountInfo } from '@axium/mobile/account';
	import Icon from '@axium/mobile/components/Icon';
	import IconButton from '@axium/mobile/components/IconButton';
	import Overlay from '@axium/mobile/components/Overlay';
	import ProgressRing from '@axium/mobile/components/ProgressRing';
	import Video from '@axium/mobile/components/Video';
	import { openFile } from '@axium/mobile/files';
	import { iconForMime } from '@axium/mobile/icons';
	import arrowUpRight from '@axium/mobile/icons/arrow-up-right-from-square';
	import ellipsis from '@axium/mobile/icons/ellipsis-vertical';
	import { attempt, errorMessage } from '@axium/mobile/ui';
	import type { StorageItemMetadata } from '@axium/storage/common';
	import { text } from '@james-pre/locales';
	import { File, type CreateViewEventData } from '@nativescript/core';
	import { onDestroy } from 'svelte';
	import { fetchItem, itemMenu } from './actions';
	import { imageView } from './previews';

	const {
		item,
		account,
		onclose,
		...rest
	}: {
		item: StorageItemMetadata;
		account: AccountInfo;
		onclose(): void;
		[key: string]: unknown;
	} = $props();

	const kind = item.type == 'application/pdf' ? 'pdf' : ['image', 'text', 'video'].find(kind => item.type.startsWith(kind + '/'));

	let path = $state<string | null>(null),
		pdf: app.axium.files.PdfView | undefined,
		error = $state<string | null>(null),
		opening = $state(false);

	async function open(): Promise<void> {
		opening = true;
		try {
			path ??= (await fetchItem(item)).path;
			openFile(path, item.type);
		} finally {
			opening = false;
		}
	}

	/** Shows a native view made from the downloaded file. */
	function create(event: CreateViewEventData, view: (context: android.content.Context, path: string) => android.view.View): void {
		try {
			event.view = view(event.context, path!);
		} catch (thrown) {
			error = errorMessage(thrown);
			event.view = new android.view.View(event.context);
		}
	}

	onDestroy(() => pdf?.close());

	if (kind && kind != 'video')
		fetchItem(item)
			.then(downloaded => (path = downloaded.path))
			.catch(thrown => (error = errorMessage(thrown)));
</script>

<Overlay title={item.name} {onclose} {...rest}>
	{#snippet actions()}
		{#if opening}
			<ProgressRing size={20} margin="10 12" verticalAlignment="middle" />
		{:else}
			<IconButton icon={arrowUpRight} label={text('storage.Preview.open_with')} size={18} ontap={open} />
		{/if}
		<IconButton icon={ellipsis} label={text('mobile.more')} ontap={() => itemMenu(item, account, onclose)} />
	{/snippet}

	{#if error}
		<label class="error list-message" text={text('storage.Preview.error_loading')} textWrap verticalAlignment="top" />
	{:else if kind == 'video'}
		<Video src={new URL(item.dataURL, prefix).href} onerror={() => (error = text('storage.Preview.error_loading'))} />
	{:else if kind && !path}
		<stackLayout verticalAlignment="middle">
			<ProgressRing size={40} horizontalAlignment="center" marginBottom={12} />
			<label class="subtle" text={text('storage.Preview.loading')} horizontalAlignment="center" />
		</stackLayout>
	{:else if kind == 'image' && path}
		<placeholder class="content" oncreatingView={event => create(event, imageView)} />
	{:else if kind == 'pdf' && path}
		<placeholder oncreatingView={event => create(event, (context, path) => (pdf = new app.axium.files.PdfView(context, path)))} />
	{:else if kind == 'text' && path}
		<textView class="plain content text" text={File.fromPath(path).readTextSync()} editable={false} />
	{:else}
		<stackLayout class="unavailable" verticalAlignment="middle">
			<Icon icon={iconForMime(item.type)} size={48} horizontalAlignment="center" />
			<label class="subtle" text={text('storage.Preview.preview_unavailable')} horizontalAlignment="center" />
			<button text={text('storage.Preview.open_with')} horizontalAlignment="center" ontap={() => !opening && attempt(open)} />
		</stackLayout>
	{/if}
</Overlay>

<style>
	.content {
		margin: 8 16 16 16;
	}

	.text {
		font-family: monospace;
		font-size: 14;
	}

	.unavailable > * {
		margin-bottom: 16;
	}
</style>
