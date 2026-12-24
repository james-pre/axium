<script lang="ts">
	import { goto } from '$app/navigation';
	import { text } from '@axium/client';
	import { toast } from '@axium/client/toast';
	import { Init } from '@axium/contacts';
	import { saveContact } from '@axium/contacts/client/sync';
	import { InitForm } from '@axium/contacts/components';

	const { data } = $props();

	let init = $state<Init>({
		emails: [],
		phones: [],
		addresses: [],
		relationships: [],
		urls: [],
		dates: [],
		custom: [],
	});

	async function save() {
		try {
			const contact = await saveContact(data.sync, data.session.userId, init);
			await goto('/contacts/' + contact.id);
		} catch (e) {
			await toast('error', e);
		}
	}
</script>

<svelte:head>
	<title>{text('contacts.init.title')}</title>
</svelte:head>

<InitForm bind:init contacts={data.sync.get('contacts')} {save} />
