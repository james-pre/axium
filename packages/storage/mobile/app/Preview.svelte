<script lang="ts">
	import type { AccountInfo } from '@axium/mobile/account';
	import Icon from '@axium/mobile/components/Icon';
	import ProgressRing from '@axium/mobile/components/ProgressRing';
	import { openFile } from '@axium/mobile/files';
	import { iconForMime } from '@axium/mobile/icons';
	import arrowLeft from '@axium/mobile/icons/arrow-left';
	import arrowUpRight from '@axium/mobile/icons/arrow-up-right-from-square';
	import ellipsis from '@axium/mobile/icons/ellipsis-vertical';
	import { attempt, errorMessage } from '@axium/mobile/ui';
	import type { StorageItemMetadata } from '@axium/storage/common';
	import { text } from '@james-pre/locales';
	import { File, ImageSource } from '@nativescript/core';
	import { fetchItem, itemMenu } from './actions';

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

	const kind = item.type.startsWith('image/') ? 'image' : item.type.startsWith('text/') ? 'text' : null;

	let path = $state<string | null>(null),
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

	if (kind)
		fetchItem(item)
			.then(downloaded => (path = downloaded.path))
			.catch(thrown => (error = errorMessage(thrown)));
</script>

<gridLayout rows="auto, *" class="Preview" {...rest}>
	<gridLayout row="0" columns="auto, *, auto, auto" class="bar">
		<gridLayout col="0" class="action" ontap={onclose}>
			<Icon icon={arrowLeft} size={20} />
		</gridLayout>
		<label col="1" class="name" text={item.name} verticalAlignment="middle" />
		<gridLayout col="2" class="action" ontap={() => !opening && attempt(open)}>
			{#if opening}
				<ProgressRing size={20} />
			{:else}
				<Icon icon={arrowUpRight} size={18} />
			{/if}
		</gridLayout>
		<gridLayout col="3" class="action" ontap={() => attempt(() => itemMenu(item, account, onclose))}>
			<Icon icon={ellipsis} size={20} />
		</gridLayout>
	</gridLayout>

	{#if error}
		<label row="1" class="error list-message" text={text('storage.Preview.error_loading')} textWrap verticalAlignment="top" />
	{:else if kind && !path}
		<stackLayout row="1" verticalAlignment="middle">
			<ProgressRing size={40} horizontalAlignment="center" marginBottom={12} />
			<label class="subtle" text={text('storage.Preview.loading')} horizontalAlignment="center" />
		</stackLayout>
	{:else if kind == 'image' && path}
		<image row="1" src={ImageSource.fromFileSync(path)} stretch="aspectFit" class="content" />
	{:else if kind == 'text' && path}
		<textView row="1" class="plain content text" text={File.fromPath(path).readTextSync()} editable={false} />
	{:else}
		<stackLayout row="1" class="unavailable" verticalAlignment="middle">
			<Icon icon={iconForMime(item.type)} size={48} horizontalAlignment="center" />
			<label class="subtle" text={text('storage.Preview.preview_unavailable')} horizontalAlignment="center" />
			<button text={text('storage.Preview.open_with')} horizontalAlignment="center" ontap={() => !opening && attempt(open)} />
		</stackLayout>
	{/if}
</gridLayout>

<style>
	.Preview {
		background-color: var(--bg-normal);
	}

	.bar {
		padding: 4 8;
	}

	.action {
		padding: 10 12;
	}

	.name {
		font-size: 18;
		color: var(--fg-strong);
	}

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
