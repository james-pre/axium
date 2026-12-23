<script lang="ts">
	import { text } from '@axium/client';
	import type { SystemUser } from '@axium/sysadmin/common';
	import UserCard from './UserCard.svelte';
	import './cards.css';

	let { users = $bindable() }: { users: SystemUser[] } = $props();
</script>

{#if users.length}
	<div class="sysadmin-cards">
		{#each users as user, i (user.id)}
			<UserCard bind:user={users[i]} deleted={() => users.splice(i, 1)} />
		{/each}
	</div>
{:else}
	<p class="subtle">{text('sysadmin.no_system_users')}</p>
{/if}
