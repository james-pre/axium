<script lang="ts">
	import { text } from '@axium/client';
	import { closeOnBackGesture } from '@axium/client/attachments';
	import { Audio, Icon, Video } from '@axium/client/components';
	import { attachmentURL, previewKind } from '@axium/email/client';
	import type { Attachment } from '@axium/email/common';

	const { attachment, onclose }: { attachment: Attachment; onclose(): unknown } = $props();

	const kind = $derived(previewKind(attachment));
	const source = $derived(attachmentURL(attachment, true));
	const media = $derived({ name: attachment.filename, size: attachment.size.bytes, type: attachment.contentType });

	async function loadText(url: string): Promise<string> {
		const response = await fetch(url);
		if (!response.ok) throw new Error(response.statusText);
		return await response.text();
	}

	function open(dialog: HTMLDialogElement) {
		dialog.showModal();
	}
</script>

<dialog {@attach open} {@attach closeOnBackGesture} {onclose}>
	<div class="header">
		<strong>{attachment.filename}</strong>
		<a href={attachmentURL(attachment)} download={attachment.filename} title={text('email.download')}><Icon i="download" /></a>
		<button type="button" class="reset" title={text('email.close')} onclick={onclose}><Icon i="xmark" --size="20px" /></button>
	</div>

	<div class="content">
		{#if kind == 'image'}
			<img src={source} alt={attachment.filename} />
		{:else if kind == 'audio'}
			<Audio src={source} {...media} />
		{:else if kind == 'video'}
			<Video src={source} {...media} />
		{:else if kind == 'pdf'}
			<iframe src={source} title={attachment.filename}></iframe>
		{:else if kind == 'text'}
			{#await loadText(source) then content}
				<pre>{content}</pre>
			{:catch}
				<p>{text('email.preview_failed')}</p>
			{/await}
		{/if}
	</div>
</dialog>

<style>
	dialog {
		width: calc(100% - 2em);
		height: calc(100dvh - 2em);
		max-height: none;

		&:open {
			display: flex;
			flex-direction: column;
			gap: 1em;
		}
	}

	.header {
		display: flex;
		align-items: center;
		gap: 1em;

		strong {
			flex: 1;
			min-width: 0;
			overflow: hidden;
			text-overflow: ellipsis;
			white-space: nowrap;
		}
	}

	.content {
		flex: 1;
		min-height: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		overflow: auto;
	}

	img {
		max-width: 100%;
		max-height: 100%;
		object-fit: contain;
	}

	iframe {
		width: 100%;
		height: 100%;
		border: none;
	}

	pre {
		align-self: stretch;
		width: 100%;
		margin: 0;
		overflow: auto;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
</style>
