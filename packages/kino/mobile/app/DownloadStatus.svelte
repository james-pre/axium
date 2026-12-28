<script lang="ts">
	import { cancelDownload, selectDownloadFile } from '@axium/kino/client';
	import type { KinoDownload } from '@axium/kino/common';
	import { downloads } from '@axium/kino/downloads';
	import IconButton from '@axium/mobile/components/IconButton';
	import ProgressBar from '@axium/mobile/components/ProgressBar';
	import xmark from '@axium/mobile/icons/xmark';
	import { attempt, confirmAction, showMenu } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { duration } from 'utilium/format';
	import { store } from './store.svelte';

	const { download }: { download: KinoDownload } = $props();

	/** Whether the user started the download or is an administrator */
	const canManage = $derived(!!store.user && (store.user.isAdmin || store.user.id == download.userId));

	const measured = $derived(download.state == 'downloading');

	const detail = $derived(
		[
			text('mobile.transfers.progress', {
				transferred: download.downloaded.toLocaleString(),
				total: download.size.toLocaleString(),
			}),
			text('kino.mobile.rate', { rate: download.downloadRate.toLocaleString() }),
			download.remaining !== null && text('kino.mobile.remaining', { remaining: duration(download.remaining) }),
		]
			.filter(Boolean)
			.join(', ')
	);

	async function cancel(): Promise<void> {
		if (download.state != 'failed' && !(await confirmAction(text('kino.torrent.cancel_confirm'), text('kino.torrent.cancel')))) return;
		await cancelDownload(download.hash);
		downloads.delete(download.hash);
	}

	function pick(): Promise<void> {
		return showMenu(
			{ header: text('kino.torrent.pick_title') },
			...(download.choices ?? []).map(({ index, path, size }) => ({
				text: `${path.slice(path.lastIndexOf('/') + 1)}, ${size.toLocaleString()}`,
				action: async () => {
					const selected = await selectDownloadFile(download.hash, index);
					downloads.set(selected.hash, selected);
				},
			}))
		);
	}
</script>

<gridLayout rows="auto, auto, auto" columns="*, auto" class="DownloadStatus">
	<label
		row="0"
		col="0"
		class={download.state == 'failed' ? 'error' : ''}
		text={text(`kino.torrent.state.${download.state}`)}
		textWrap
		verticalAlignment="middle"
	/>
	{#if download.state == 'failed'}
		<label row="1" col="0" class="subtle" text={download.error ?? ''} textWrap />
	{:else if download.state == 'selecting'}
		{#if canManage}
			<label row="1" col="0" class="subtle" text={text('kino.torrent.pick_hint')} textWrap />
			<button row="2" col="0" text={text('kino.torrent.pick')} horizontalAlignment="left" marginTop={8} ontap={() => attempt(pick)} />
		{/if}
	{:else}
		<ProgressBar row="1" col="0" value={measured ? download.progress : null} margin="6 0" />
		{#if measured}
			<label row="2" col="0" class="subtle" text={detail} textWrap />
		{/if}
	{/if}
	{#if canManage}
		<IconButton
			rowSpan="3"
			col="1"
			icon={xmark}
			label={text(download.state == 'failed' ? 'kino.torrent.dismiss' : 'kino.torrent.cancel')}
			ontap={cancel}
		/>
	{/if}
</gridLayout>

<style>
	.DownloadStatus {
		background-color: var(--bg-alt);
		border-radius: 12;
		padding: 12 4 12 16;
	}
</style>
