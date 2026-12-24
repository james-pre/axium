<script lang="ts">
	import { episodeToWatch, getTv, getViews, releaseYear } from '@axium/kino/client';
	import IconButton from '@axium/mobile/components/IconButton';
	import upload from '@axium/mobile/icons/upload';
	import { text } from '@james-pre/locales';
	import Detail from './Detail.svelte';
	import MediaCard from './MediaCard.svelte';
	import OfflineButton from './OfflineButton.svelte';
	import { watchEpisode } from './play';
	import { Resource } from './resource.svelte';
	import { screens } from './screens.svelte';
	import { store } from './store.svelte';
	import { pickEpisodes, showUploads } from './uploads.svelte';
	import UploadStatus from './UploadStatus.svelte';
	import WatchButton from './WatchButton.svelte';

	const { id, onclose, ...rest }: { id: number; onclose(): void; [key: string]: unknown } = $props();

	const loaded = new Resource(async () => {
		const [show, [view]] = await Promise.all([getTv(id), getViews({ type: 'tv', id, limit: 1 }).catch(() => [])]);
		return { show, view, episode: await episodeToWatch(id, view) };
	});

	const show = $derived(loaded.value?.show);
	const offered = $derived(loaded.value?.episode);
</script>

<Detail
	title={show?.name ?? ''}
	imagePath={show?.poster_path}
	backdropPath={show?.backdrop_path}
	date={show?.first_air_date}
	dateKind="aired"
	overview={show?.overview ?? null}
	loaded={!!show}
	error={loaded.error}
	refreshing={loaded.loading}
	onrefresh={() => loaded.load()}
	{onclose}
	{...rest}
>
	{#snippet bar()}
		{#if store.options.upload}
			<IconButton icon={upload} label={text('kino.mobile.upload_episodes')} ontap={() => pickEpisodes(id)} />
		{/if}
	{/snippet}

	{#snippet actions()}
		<UploadStatus margin="16 16 0 16" shown={showUploads(id)} />
		{#if show && offered}
			<WatchButton
				progress={loaded.value?.view}
				detail="{text('kino.episode_code', { season: offered.season_number, episode: offered.episode_number })} {offered.name}"
				ontap={() => watchEpisode(show, offered.season_number, offered.episode_number)}
			/>
		{/if}
		{#if show}
			<OfflineButton target={{ type: 'show', id }} name={show.name} margin="8 8 0 8" />
		{/if}
	{/snippet}

	<label class="heading" text={text('kino.seasons')} />
	{#if show?.seasons?.length}
		<scrollView orientation="horizontal" scrollBarIndicatorVisible={false}>
			<stackLayout orientation="horizontal" class="seasons">
				{#each show.seasons as season (season.season_number)}
					<MediaCard
						path={season.poster_path}
						title={season.name}
						detail={releaseYear(season.air_date)}
						width={116}
						marginRight={12}
						ontap={() => screens.push({ kind: 'season', id, season: season.season_number })}
					/>
				{/each}
			</stackLayout>
		</scrollView>
	{:else}
		<label class="subtle none" text={text('kino.mobile.no_seasons')} textWrap />
	{/if}
</Detail>

<style>
	.seasons {
		padding: 4 4 0 16;
	}

	.none {
		margin: 0 16;
	}
</style>
