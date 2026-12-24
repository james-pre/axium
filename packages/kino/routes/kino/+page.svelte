<script lang="ts">
	import { text } from '@axium/client';
	import { Boundary } from '@axium/client/components';
	import { CardGrid, MediaCard, MediaGrid, RecentGrid } from '@axium/kino/components';
	import { offline, offlineStatus, offlineText } from '@axium/kino/offline';
	import RecentSearches from './RecentSearches.svelte';

	const { data } = $props();

	const movies = $derived(data.movies.map(movie => ({ ...movie, type: 'movie' as const })));
	const shows = $derived(data.shows.map(show => ({ ...show, type: 'tv' as const })));
</script>

<svelte:head>
	<title>{text('page.kino.title')}</title>
</svelte:head>

<h1>{text('page.kino.heading')}</h1>

<Boundary error="page.kino.recent_failed" inline>
	{const views = await data.views}
	{#if views.length}
		<section>
			<h2>{text('page.kino.recently_watched')}</h2>
			<RecentGrid {views} />
		</section>
	{/if}
</Boundary>

{#if offline.groups.length}
	<section>
		<h2><a href="/kino/offline">{text('kino.offline.title')}</a></h2>
		<CardGrid>
			{#each offline.groups as { target, title, poster, items } (target.type + target.id)}
				{const status = $derived(offlineStatus(items))}
				<MediaCard
					href="{target.type == 'movie' ? '/movies' : '/tv'}/{target.id}"
					{title}
					{poster}
					progress={status.state == 'downloading' ? status.progress : undefined}
					failed={status.state == 'failed'}
					details={status.state != 'ready'
						? offlineText(status)
						: target.type == 'show'
							? text('kino.offline.episodes', { count: items.length })
							: ''}
				/>
			{/each}
		</CardGrid>
	</section>
{/if}

<Boundary error="page.kino.searches_failed" inline>
	<RecentSearches items={await data.searches} />
</Boundary>

{#if !movies.length && !shows.length}
	<p class="subtle">{text('page.kino.empty')}</p>
{:else}
	{#if movies.length}
		<section>
			<h2>{text('page.kino.recent_movies')}</h2>
			<MediaGrid items={movies} empty={text('page.kino.movies.empty')} />
		</section>
	{/if}

	{#if shows.length}
		<section>
			<h2>{text('page.kino.recent_tv')}</h2>
			<MediaGrid items={shows} empty={text('page.kino.tv.empty')} />
		</section>
	{/if}
{/if}

<style>
	h1 {
		margin: 0;
	}

	section {
		display: flex;
		flex-direction: column;
		gap: 0.75em;
	}

	h2 {
		margin: 0;
		font-size: 1.15em;
	}
</style>
