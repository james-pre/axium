<script lang="ts">
	import { startDownload } from '@axium/kino/client';
	import type { KinoDownload, KinoDownloadTarget } from '@axium/kino/common';
	import { downloads, findDownload } from '@axium/kino/downloads';
	import magnetIcon from '@axium/mobile/icons/magnet';
	import uploadIcon from '@axium/mobile/icons/upload';
	import { attempt, promptText, showMenu } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import DownloadStatus from './DownloadStatus.svelte';
	import { refresh, store } from './store.svelte';
	import { pickEpisodes, pickUpload, targetUploads } from './uploads.svelte';
	import UploadStatus from './UploadStatus.svelte';

	const {
		target,
		emptyText,
		canUpload = false,
	}: {
		target: KinoDownloadTarget;
		/** Shown when nothing is being added */
		emptyText?: string;
		canUpload?: boolean;
	} = $props();

	const download = $derived(findDownload(target));
	const uploading = $derived(targetUploads(target));
	const offersUpload = $derived(canUpload && store.options.upload);

	let previous: KinoDownload | undefined;

	/** Shows what a download added once it is done. */
	$effect(() => {
		if (previous && !download) void attempt(refresh);
		previous = download;
	});

	function upload(): Promise<unknown> {
		return target.type == 'season' ? pickEpisodes(target.id, target.season) : pickUpload(target);
	}

	async function addMagnet(): Promise<void> {
		const magnet = await promptText(text('kino.magnet.title'), '', text('kino.magnet.submit'), {
			keyboardType: 'url',
			autocapitalizationType: 'none',
			autocorrect: false,
		});
		if (!magnet?.trim()) return;
		const started = await startDownload({ target, magnet: magnet.trim() });
		downloads.set(started.hash, started);
	}

	function add(): Promise<unknown> {
		if (!store.options.magnet) return upload();
		if (!offersUpload) return addMagnet();
		return showMenu(
			{ header: text('kino.add_to_library') },
			{ icon: uploadIcon, text: text('kino.add.upload'), action: upload },
			{ icon: magnetIcon, text: text('kino.add.magnet'), action: addMagnet }
		);
	}
</script>

<stackLayout class="AddToLibrary">
	{#if download}
		<DownloadStatus {download} />
	{:else if uploading.length}
		<UploadStatus shown={uploading} />
	{:else}
		{#if emptyText}
			<label class="subtle" text={emptyText} textWrap marginBottom={12} />
		{/if}
		{#if offersUpload || store.options.magnet}
			<button text={text('kino.add_to_library')} horizontalAlignment="left" ontap={() => attempt(add)} />
		{/if}
	{/if}
</stackLayout>

<style>
	.AddToLibrary {
		margin: 16 16 0 16;
	}
</style>
