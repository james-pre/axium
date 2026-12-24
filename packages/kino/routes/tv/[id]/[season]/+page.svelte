<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import { text } from '@axium/client';
	import { uploadSeasonDrop } from '@axium/kino/client/frontend';
	import { AddToLibrary, DropZone, EpisodeList, MediaDetail, OfflineButton, TvWatchButton } from '@axium/kino/components';

	const { data } = $props();

	const { show, season } = $derived(data);
</script>

<svelte:head>
	<title>{show.name} — {season.name}</title>
</svelte:head>

<DropZone
	label={text('kino.drop_season')}
	onDrop={async entries => {
		if (await uploadSeasonDrop(entries, show.id, season.season_number)) await refreshAll();
	}}
>
	<MediaDetail
		title={season.name}
		imagePath={season.poster_path}
		backdropPath={show.backdrop_path}
		date={season.air_date}
		dateKind="aired"
		overview={season.overview}
	>
		{#snippet context()}
			<a href="/tv/{show.id}">{show.name}</a>
		{/snippet}

		{#snippet actions()}
			<TvWatchButton id={show.id} view={data.view} {season} />
			{#if !season.episodes?.some(episode => episode.upload)}
				<AddToLibrary
					target={{ type: 'season', id: show.id, season: season.season_number }}
					user={data.session?.user}
					onDownloadEnd={() => refreshAll()}
				/>
			{:else}
				<OfflineButton target={{ type: 'season', id: show.id, season: season.season_number }} name={season.name} />
			{/if}
		{/snippet}

		<section>
			<h2>{text('kino.episodes')}</h2>
			<EpisodeList id={show.id} season={season.season_number} episodes={season.episodes} />
			<span class="subtle hint">{text('kino.drop_season_hint')}</span>
		</section>
	</MediaDetail>
</DropZone>

<style>
	section {
		display: flex;
		flex-direction: column;
		gap: 0.75em;
	}

	h2 {
		margin: 0;
		font-size: 1.15em;
	}

	.hint {
		font-size: 0.85em;
	}
</style>
