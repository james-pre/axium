<script lang="ts">
	import type { Contact } from '@axium/contacts/common';
	import Overlay from '@axium/mobile/components/Overlay';
	import { text } from '@james-pre/locales';
	import ContactList from './ContactList.svelte';
	import { store } from './store.svelte';

	const {
		exclude,
		onpick,
		onclose,
	}: {
		/** IDs of contacts to leave out */
		exclude: (string | undefined)[];
		onpick(contact: Contact): void;
		onclose(): void;
	} = $props();
</script>

<Overlay title={text('contacts.mobile.pick_contact')} {onclose}>
	<ContactList contacts={store.contacts.filter(contact => !exclude.includes(contact.id))} onopen={onpick} />
</Overlay>
