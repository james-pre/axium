<script lang="ts">
	import { text } from '@axium/client';
	import { contextMenu } from '@axium/client/attachments';
	import { Icon } from '@axium/client/components';
	import { forMime } from '@axium/core/icons';
	import { apps } from '@axium/core/apps';
	import { attachmentURL, previewKind, saveToFiles } from '@axium/email/client';
	import type { Attachment } from '@axium/email/common';
	import { bytes as formatBytes } from 'utilium/format';
	import { toastStatus } from '@axium/client/toast';
	import AttachmentPreview from './AttachmentPreview.svelte';

	const {
		attachments,
		onremove,
	}: {
		attachments: Attachment[];
		/** Shows a button to remove each attachment */
		onremove?(attachment: Attachment): unknown;
	} = $props();

	let previewed = $state<Attachment>();

	const hasFiles = apps.has('files');

	function download({ emailId, id, filename }: Attachment) {
		const link = document.createElement('a');
		link.href = attachmentURL({ emailId, id });
		link.download = filename;
		link.click();
	}

	function open(attachment: Attachment) {
		if (previewKind(attachment)) previewed = attachment;
		else download(attachment);
	}

	function save(attachment: Attachment) {
		void toastStatus(saveToFiles(attachment), text('email.toast_saved_to_files'));
	}
</script>

<div class="AttachmentList">
	{#each attachments as attachment (attachment.id)}
		<div
			class="attachment"
			{@attach contextMenu(
				{ i: 'download', text: text('email.download'), action: () => download(attachment) },
				hasFiles && !onremove && { i: 'floppy-disk', text: text('email.save_to_files'), action: () => save(attachment) }
			)}
		>
			<button type="button" class="reset open" title={attachment.filename} onclick={() => open(attachment)}>
				<Icon i={forMime(attachment.contentType)} />
				<span class="name">{attachment.filename}</span>
				<span class="subtle">{formatBytes(attachment.size)}</span>
			</button>
			{#if onremove}
				<button type="button" class="reset" title={text('email.remove_attachment')} onclick={() => onremove(attachment)}>
					<Icon i="xmark" --size="14px" />
				</button>
			{:else}
				<button type="button" class="reset" title={text('email.download')} onclick={() => download(attachment)}>
					<Icon i="download" --size="14px" />
				</button>
				{#if hasFiles}
					<button type="button" class="reset" title={text('email.save_to_files')} onclick={() => save(attachment)}>
						<Icon i="floppy-disk" --size="14px" />
					</button>
				{/if}
			{/if}
		</div>
	{/each}
</div>

{#if previewed}
	<AttachmentPreview attachment={previewed} onclose={() => (previewed = undefined)} />
{/if}

<style>
	.AttachmentList {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5em;
	}

	.attachment {
		display: inline-flex;
		align-items: center;
		gap: 0.75em;
		max-width: 100%;
		padding: 0.4em 0.75em;
		border: var(--border-accent);
		border-radius: 0.5em;

		&:hover {
			background-color: var(--bg-accent);
		}

		button {
			display: inline-flex;
			align-items: center;
			flex-shrink: 0;
		}

		.open {
			gap: 0.5em;
			flex-shrink: 1;
			min-width: 0;
		}

		.subtle {
			white-space: nowrap;
		}
	}

	.name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		max-width: 16em;
	}
</style>
