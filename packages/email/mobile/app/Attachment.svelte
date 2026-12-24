<script lang="ts">
	import type { Attachment } from '@axium/email/common';
	import FilePreview from '@axium/mobile/components/FilePreview';
	import IconButton from '@axium/mobile/components/IconButton';
	import Overlay from '@axium/mobile/components/Overlay';
	import ellipsis from '@axium/mobile/icons/ellipsis-vertical';
	import { text } from '@james-pre/locales';
	import { attachmentMenu, openAttachment } from './actions';
	import { loadAttachment } from './contents';

	const { attachment, onclose, ...rest }: { attachment: Attachment; onclose(): void; [key: string]: unknown } = $props();
</script>

<Overlay title={attachment.filename} {onclose} {...rest}>
	{#snippet actions()}
		<IconButton icon={ellipsis} label={text('mobile.more')} ontap={() => attachmentMenu(attachment)} />
	{/snippet}

	<FilePreview type={attachment.contentType} load={() => loadAttachment(attachment)} onopen={() => openAttachment(attachment)} />
</Overlay>
