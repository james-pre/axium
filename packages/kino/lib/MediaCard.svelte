<script lang="ts">
	import { mediaDate, mediaTitle, releaseYear } from '@axium/kino/client';
	import type { KinoSearchResults } from '@axium/kino/common';
	import Poster from './Poster.svelte';

	const { item }: { item: KinoSearchResults[number] } = $props();

	const href = $derived(item.type == 'movie' ? `/movies/${item.id}` : `/tv/${item.id}`);
	const title = $derived(mediaTitle(item));
	const date = $derived(mediaDate(item));
</script>

<a class="MediaCard" {href}>
	<Poster path={item.poster_path} type="poster" size="w342" alt={title} />
	<span class="title">{title}</span>
	{#if date}
		<span class="subtle year">{releaseYear(date)}</span>
	{/if}
</a>

<style>
	.MediaCard {
		display: flex;
		flex-direction: column;
		gap: 0.25em;
		text-decoration: none;
		color: inherit;

		&:hover .title {
			color: var(--fg-strong);
		}
	}

	.title {
		text-wrap: balance;
		line-height: 1.2;
	}

	.year {
		font-size: 0.85em;
	}
</style>
