<script lang="ts">
	import { mediaDate, mediaTitle, releaseYear } from '@axium/kino/client';
	import type { KinoSearchResults } from '@axium/kino/common';
	import CardGrid from './CardGrid.svelte';
	import MediaCard from './MediaCard.svelte';

	const { items, empty }: { items: KinoSearchResults; empty: string } = $props();
</script>

{#if items.length}
	<CardGrid>
		{#each items as item (item.type + item.id)}
			<MediaCard
				href="{item.type == 'movie' ? '/movies' : '/tv'}/{item.id}"
				title={mediaTitle(item)}
				poster={item.poster_path}
				details={releaseYear(mediaDate(item))}
			/>
		{/each}
	</CardGrid>
{:else}
	<p class="subtle">{empty}</p>
{/if}
