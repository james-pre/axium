<script lang="ts">
	import { focusField, type PromptOptions } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { closeModal } from '@nativescript-community/svelte-native';
	import Sheet from './Sheet.svelte';

	const {
		title,
		initial,
		submitText,
		options = {},
	}: { title: string; initial: string; submitText: string; options?: PromptOptions } = $props();

	let value = $state(initial);
</script>

<Sheet keyboard>
	<stackLayout class="Prompt">
		<label class="title" text={title} textWrap />
		<textField
			bind:text={value}
			keyboardType={options.keyboardType}
			autocapitalizationType={options.autocapitalizationType ?? 'sentences'}
			autocorrect={options.autocorrect ?? true}
			returnKeyType="done"
			onreturnPress={() => closeModal(value)}
			onloaded={focusField}
		/>
		<gridLayout rows="auto" columns="*, auto, auto" class="actions">
			<button col="1" class="secondary" text={text('generic.cancel')} ontap={() => closeModal(null)} />
			<button col="2" text={submitText} ontap={() => closeModal(value)} />
		</gridLayout>
	</stackLayout>
</Sheet>

<style>
	.Prompt {
		padding: 0 8;
	}

	.title {
		font-size: 18;
		margin-bottom: 12;
	}

	.actions {
		margin-top: 12;
	}

	.actions > Button {
		margin-left: 8;
	}
</style>
