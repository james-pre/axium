<script lang="ts">
	import { userInfo } from '@axium/client';
	import { ProfilePicture, UserPFP } from '@axium/client/components';
	import type { InitNoExternal } from '@axium/contacts';
	import { name as formatName } from '@axium/contacts/client/format';

	let { contact, isDefault = $bindable() }: { contact: InitNoExternal & { id: string }; isDefault?: boolean } = $props();
</script>

{#if contact.linkedUserId}
	<UserPFP user={await userInfo(contact.linkedUserId)} bind:isDefault />
{:else}
	<ProfilePicture path="/raw/contacts/pfp/{contact.id}" name={formatName(contact)} bind:isDefault />
{/if}
