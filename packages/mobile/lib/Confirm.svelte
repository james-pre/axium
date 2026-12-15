<script lang="ts">
	import { text } from '@james-pre/locales';
	import { closeModal } from '@nativescript-community/svelte-native';

	const { message, confirmText }: { message: string; confirmText: string } = $props();
</script>

<stackLayout class="Confirm dialog" verticalAlignment="top">
	<label class="message" text={message} textWrap={true} />
	<gridLayout rows="auto" columns="*, auto, auto" class="actions">
		<button col="1" class="secondary" text={text('generic.cancel')} ontap={() => closeModal(false)} />
		<button col="2" class="danger" text={confirmText} ontap={() => closeModal(true)} />
	</gridLayout>
</stackLayout>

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
