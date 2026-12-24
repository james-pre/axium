<script lang="ts">
	import type { Attachment } from '@axium/email/common';
	import Icon from '@axium/mobile/components/Icon';
	import IconButton from '@axium/mobile/components/IconButton';
	import ProgressRing from '@axium/mobile/components/ProgressRing';
	import { iconForMime } from '@axium/mobile/icons';
	import xmark from '@axium/mobile/icons/xmark';
	import { attempt } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { bytes } from 'utilium/format';
	import { attachmentMenu } from './actions';
	import { uploads } from './attachments.svelte';
	import { openScreen } from './screens.svelte';

	const {
		attachments,
		onremove,
		...rest
	}: {
		attachments: Attachment[];
		/** Shows a button to remove each attachment */
		onremove?(attachment: Attachment): unknown;
		[key: string]: unknown;
	} = $props();
</script>

<stackLayout {...rest}>
	{#each attachments as attachment (attachment.id)}
		{const progress = $derived(uploads.get(attachment.id))}
		<gridLayout columns="*, auto" class="attachment">
			<gridLayout
				col="0"
				columns="auto, *, auto"
				class="file"
				ontap={() => openScreen({ kind: 'attachment', attachment })}
				onlongPress={() => attempt(() => attachmentMenu(attachment))}
			>
				{#if progress === undefined}
					<Icon col="0" icon={iconForMime(attachment.contentType)} size={18} class="accent" verticalAlignment="middle" />
				{:else}
					<ProgressRing col="0" value={progress} size={18} verticalAlignment="middle" />
				{/if}
				<label col="1" class="name" text={attachment.filename} maxLines={1} verticalAlignment="middle" />
				<label col="2" class="subtle" text={bytes(attachment.size)} verticalAlignment="middle" />
			</gridLayout>
			{#if onremove}
				<IconButton
					col="1"
					icon={xmark}
					size={14}
					label={text('email.remove_attachment')}
					ontap={() => attempt(() => onremove(attachment))}
				/>
			{/if}
		</gridLayout>
	{/each}
</stackLayout>

<style>
	.attachment {
		margin-top: 6;
		border-width: 1;
		border-color: var(--border-accent-color);
		border-radius: 8;
	}

	.file {
		padding: 10 14;
	}

	.name {
		margin: 0 12;
		font-size: 15;
	}
</style>
