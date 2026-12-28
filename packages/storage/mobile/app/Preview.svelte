<script lang="ts">
	import { prefix } from '@axium/client/requests';
	import type { AccountInfo } from '@axium/mobile/account';
	import FilePreview from '@axium/mobile/components/FilePreview';
	import IconButton from '@axium/mobile/components/IconButton';
	import Overlay from '@axium/mobile/components/Overlay';
	import ProgressRing from '@axium/mobile/components/ProgressRing';
	import { openFile } from '@axium/mobile/files';
	import arrowUpRight from '@axium/mobile/icons/arrow-up-right-from-square';
	import ellipsis from '@axium/mobile/icons/ellipsis-vertical';
	import { contentPath, type StorageItemMetadata } from '@axium/storage/common';
	import { text } from '@james-pre/locales';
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

	let path = $state<string | null>(null),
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

	<FilePreview
		type={item.type}
		stream={new URL(contentPath(item.id), prefix).href}
		load={async () => (path = (await fetchItem(item)).path)}
		onopen={() => !opening && open()}
	/>
</Overlay>
