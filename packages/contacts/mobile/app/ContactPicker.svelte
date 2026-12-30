<script lang="ts">
	import type { Contact } from '@axium/contacts/common';
	import Icon from '@axium/mobile/components/Icon';
	import Overlay from '@axium/mobile/components/Overlay';
	import { text } from '@james-pre/locales';
	import ContactList from './ContactList.svelte';
	import { store } from './store.svelte';

	const {
		title = text('contacts.mobile.pick_contact'),
		exclude = [],
		oncreate,
		onpick,
		onclose,
	}: {
		title?: string;
		/** IDs of contacts to leave out */
		exclude?: (string | undefined)[];
		/** Offers a new contact instead of an existing one */
		oncreate?(): void;
		onpick(contact: Contact): void;
		onclose(): void;
	} = $props();
</script>

<Overlay {title} {onclose}>
	<gridLayout rows="auto, *">
		{#if oncreate}
			<gridLayout row="0" rows="auto" columns="58, *" class="create" ontap={oncreate}>
				<Icon col="0" i="plus" size={20} class="accent" horizontalAlignment="center" verticalAlignment="middle" marginRight={16} />
				<label col="1" text={text('contacts.new_button')} verticalAlignment="middle" />
			</gridLayout>
		{/if}
		<ContactList row="1" contacts={store.contacts.filter(contact => !exclude.includes(contact.id))} onopen={onpick} />
	</gridLayout>
</Overlay>

<style>
	.create {
		padding: 16 20;
		color: var(--fg-accent);
	}
</style>
