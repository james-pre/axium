<script lang="ts">
	import IconButton from '@axium/mobile/components/IconButton';
	import ProgressBar from '@axium/mobile/components/ProgressBar';
	import xmark from '@axium/mobile/icons/xmark';
	import { text } from '@james-pre/locales';
	import { cancelUpload, uploads, type Upload } from './uploads.svelte';

	const { shown = uploads, ...rest }: { /** Which uploads to show, which defaults to all */ shown?: Upload[]; [key: string]: unknown } =
		$props();
</script>

<stackLayout {...rest} visibility={shown.length ? 'visible' : 'collapse'}>
	{#each shown as upload (upload)}
		<gridLayout rows="auto, auto, auto" columns="*, auto" class="UploadStatus">
			<label row="0" col="0" text={upload.label} maxLines={1} />
			<ProgressBar
				row="1"
				col="0"
				value={upload.started ? Number(upload.uploaded) / (Number(upload.total) || 1) : null}
				margin="6 0"
				verticalAlignment="middle"
			/>
			<label
				row="2"
				col="0"
				class="subtle"
				text={upload.started
					? text('mobile.transfers.progress', {
							transferred: upload.uploaded.toLocaleString(),
							total: upload.total.toLocaleString(),
						})
					: text('kino.mobile.upload_waiting')}
			/>
			<IconButton rowSpan="3" col="1" icon={xmark} label={text('kino.mobile.cancel_upload')} ontap={() => cancelUpload(upload)} />
		</gridLayout>
	{/each}
</stackLayout>

<style>
	.UploadStatus {
		background-color: var(--bg-alt);
		border-radius: 12;
		padding: 10 4 10 16;
		margin-bottom: 4;
	}
</style>
