<script lang="ts">
	import { format } from '@axium/contacts/client';
	import type { Contact } from '@axium/contacts/common';
	import Picture from '@axium/mobile/components/Picture';
	import UserPicture from '@axium/mobile/components/UserPicture';
	import { contactPicture } from './store.svelte';

	const {
		contact,
		...rest
	}: {
		contact: Contact;
		/** The diameter, in device-independent pixels */
		size?: number;
		[key: string]: unknown;
	} = $props();

	const name = $derived(format.name(contact));
</script>

{#if contact.linkedUserId}
	<UserPicture user={{ id: contact.linkedUserId, name }} {...rest} />
{:else}
	<Picture route={contact.hasPicture === false ? null : contactPicture(contact.id)} changed={contact.updatedAt} {name} {...rest} />
{/if}
