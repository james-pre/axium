<script lang="ts">
	import type { KinoMediaTarget, KinoProgress, KinoUpload } from '@axium/kino/common';
	import { extensionForType } from '@axium/kino/common';
	import Icon from '@axium/mobile/components/Icon';
	import { downloadInBackground } from '@axium/mobile/files';
	import download from '@axium/mobile/icons/download';
	import trash from '@axium/mobile/icons/trash';
	import { attempt, confirmAction, toast } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import ByteSize from '@james-pre/byte-size';
	import AddToLibrary from './AddToLibrary.svelte';
	import FailedRemux from './FailedRemux.svelte';
	import OfflineButton from './OfflineButton.svelte';
	import { refresh, store } from './store.svelte';
	import WatchButton from './WatchButton.svelte';

	const {
		upload,
		name,
		dataURL,
		target,
		progress,
		onwatch,
		deleteUpload,
	}: {
		/** The upload backing this movie or episode, or nullish when nothing has been uploaded */
		upload?: KinoUpload | null;
		/** What to name the downloaded file when the upload has no name */
		name: string;
		dataURL: string;
		target: KinoMediaTarget;
		progress?: Partial<KinoProgress> | null;
		onwatch(): unknown;
		/** Deletes the upload and its files */
		deleteUpload(): Promise<unknown>;
	} = $props();

	async function downloadFile({ name: uploadName, type }: KinoUpload): Promise<void> {
		const started = await downloadInBackground(new URL(dataURL), uploadName ?? name + (extensionForType(type) ?? ''), type);
		if (started) toast(text('kino.mobile.download_started'));
	}

	async function remove(): Promise<void> {
		if (!(await confirmAction(text('kino.delete_confirm'), text('kino.delete')))) return;
		await deleteUpload();
		toast(text('kino.delete_success'));
		await refresh();
	}
</script>

{#if upload}
	<stackLayout>
		<WatchButton {progress} ontap={onwatch} />
		<OfflineButton {target} {name} margin="8 8 0 8" />
		<gridLayout rows="auto" columns="auto, auto, *" class="secondary-actions">
			<gridLayout col="0" rows="auto" columns="auto, auto" class="action" ontap={() => attempt(() => downloadFile(upload))}>
				<Icon col="0" icon={download} size={18} verticalAlignment="middle" marginRight={10} />
				<label col="1" text={text('kino.download')} verticalAlignment="middle" />
			</gridLayout>
			{#if store.user?.isAdmin}
				<gridLayout col="1" rows="auto" columns="auto, auto" class="action" ontap={() => attempt(remove)}>
					<Icon col="0" icon={trash} size={18} class="danger" verticalAlignment="middle" marginRight={10} />
					<label col="1" class="danger-text" text={text('kino.delete')} verticalAlignment="middle" />
				</gridLayout>
			{/if}
		</gridLayout>
		<label
			class="subtle uploaded"
			text={text('kino.mobile.uploaded_detail', {
				date: upload.uploadedAt.toLocaleDateString(),
				size: ByteSize.format(upload.size),
			})}
			textWrap
		/>
		{#if store.user?.isAdmin}
			<FailedRemux {target} />
		{/if}
	</stackLayout>
{:else}
	<AddToLibrary {target} emptyText={text('kino.not_uploaded')} canUpload />
{/if}

<style>
	.secondary-actions {
		padding: 0 8;
	}

	.action {
		padding: 10 12;
	}

	.danger-text {
		color: var(--fg-danger);
	}

	.uploaded {
		margin: 4 20 0 20;
	}
</style>
