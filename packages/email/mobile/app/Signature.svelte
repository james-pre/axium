<script lang="ts">
	import { toSignature } from '@axium/email/client';
	import Overlay from '@axium/mobile/components/Overlay';
	import { emptyDocument } from '@axium/rich-text';
	import { text } from '@james-pre/locales';
	import RichEditor from './RichEditor.svelte';
	import { store, updateSettings } from './store.svelte';

	const { onclose, ...rest }: { onclose(): void; [key: string]: unknown } = $props();

	const initial = store.settings.signature ?? emptyDocument();

	let content = $state.raw(initial),
		editor = $state<ReturnType<typeof RichEditor>>();

	async function close(): Promise<void> {
		await editor?.flush();
		if (JSON.stringify(content) != JSON.stringify(initial)) await updateSettings({ signature: toSignature(content) });
		onclose();
	}
</script>

<Overlay title={text('email.settings.signature')} onclose={close} {...rest}>
	<gridLayout rows="auto, *">
		<label row="0" class="subtle" text={text('email.settings.signature_help')} textWrap margin="0 20 8 20" />
		<RichEditor
			row="1"
			bind:this={editor}
			content={initial}
			placeholder={text('email.settings.signature')}
			focused
			onchange={changed => (content = changed)}
		/>
	</gridLayout>
</Overlay>
