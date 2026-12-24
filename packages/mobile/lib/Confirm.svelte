<script lang="ts">
	import { text } from '@james-pre/locales';
	import { closeModal } from '@nativescript-community/svelte-native';
	import Dialog from './Dialog.svelte';

	const {
		message,
		confirmText,
		danger = false,
	}: {
		message: string;
		/** Leaves only a way to close the message when omitted */
		confirmText?: string;
		/** Whether confirming does something destructive */
		danger?: boolean;
	} = $props();
</script>

<Dialog>
	<label class="message" text={message} textWrap />
	<gridLayout rows="auto" columns="*, auto, auto" class="actions">
		{#if confirmText}
			<button col="1" class="secondary" text={text('generic.cancel')} ontap={() => closeModal(false)} />
			<button col="2" class={danger ? 'danger' : ''} text={confirmText} ontap={() => closeModal(true)} />
		{:else}
			<button col="2" text={text('generic.ok')} ontap={() => closeModal(false)} />
		{/if}
	</gridLayout>
</Dialog>

<style>
	.message {
		font-size: 17;
	}

	.actions {
		margin-top: 24;
	}

	.actions > button {
		margin-left: 8;
	}
</style>
