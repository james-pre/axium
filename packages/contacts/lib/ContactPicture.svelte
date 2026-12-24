<script lang="ts">
	import { userInfo } from '@axium/client';
	import { ProfilePicture, UserPFP } from '@axium/client/components';
	import type { InitNoExternal } from '@axium/contacts';
	import { name as formatName } from '@axium/contacts/client/format';

	let { contact, isDefault = $bindable() }: { contact: InitNoExternal & { id: string }; isDefault?: boolean } = $props();

	const linkedUser = $derived(contact.linkedUserId ? await userInfo(contact.linkedUserId).catch(() => null) : null);
</script>

{#if linkedUser}
	<UserPFP user={linkedUser} bind:isDefault />
{:else}
	<ProfilePicture path="/raw/contacts/pfp/{contact.id}" name={formatName(contact)} bind:isDefault />
{/if}
