<script lang="ts">
	import type { System } from '@axium/sysadmin/common';
	import { getOnlineHosts } from '@axium/sysadmin/client/web';
	import SystemCard from './SystemCard.svelte';
	import './cards.css';

	let { systems = $bindable(), empty }: { systems: System[]; empty: string } = $props();

	const onlineHosts = $derived(await getOnlineHosts());
</script>

{#if systems.length}
	<div class="sysadmin-cards">
		{#each systems as system, i (system.id)}
			<SystemCard bind:system={systems[i]} online={!!onlineHosts?.includes(system.hostname)} deleted={() => systems.splice(i, 1)} />
		{/each}
	</div>
{:else}
	<p class="subtle">{empty}</p>
{/if}
