<script lang="ts">
	import type { UserPublic } from '@axium/core';
	import ProfilePicture from './ProfilePicture.svelte';

	let { user, isDefault = $bindable() }: { user: UserPublic; isDefault?: boolean } = $props();
</script>

<ProfilePicture class="UserPFP" path="/raw/pfp/{user.id}" name={user.name} bind:isDefault />
