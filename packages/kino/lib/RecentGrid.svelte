<script lang="ts">
	import { text } from '@axium/client';
	import { type KinoView, viewProgress } from '@axium/kino/common';
	import CardGrid from './CardGrid.svelte';
	import MediaCard from './MediaCard.svelte';

	const { views }: { views: KinoView[] } = $props();

	function episodeOf({ episode }: KinoView & { type: 'tv' }): string {
		return `${text('kino.episode_code', { season: episode.season_number, episode: episode.episode_number })} · ${episode.name}`;
	}

	/** Resumes where they left off rather than starting over */
	function href(view: KinoView): string {
		if (view.type == 'movie') return `/movies/${view.movie.id}/watch`;
		return `/tv/${view.show.id}/${view.episode.season_number}/${view.episode.episode_number}/watch`;
	}
</script>

<CardGrid>
	{#each views as view (href(view))}
		{const media = view.type == 'movie' ? view.movie : view.show}
		<MediaCard
			href={href(view)}
			title={view.type == 'movie' ? view.movie.title : view.show.name}
			poster={media.poster_path}
			progress={viewProgress(view) ?? undefined}
			details={view.type == 'tv' ? episodeOf(view) : ''}
		/>
	{/each}
</CardGrid>
