<script lang="ts">
	import { episodeToWatch, formatDay, getSeason, getTv, getViews } from '@axium/kino/client';
	import { viewProgress, type KinoEpisode } from '@axium/kino/common';
	import Icon from '@axium/mobile/components/Icon';
	import IconButton from '@axium/mobile/components/IconButton';
	import ProgressBar from '@axium/mobile/components/ProgressBar';
	import circleInfo from '@axium/mobile/icons/circle-info';
	import play from '@axium/mobile/icons/play';
	import upload from '@axium/mobile/icons/upload';
	import { attempt } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import AddToLibrary from './AddToLibrary.svelte';
	import Detail from './Detail.svelte';
	import { watchEpisode } from './play';
	import OfflineButton from './OfflineButton.svelte';
	import Poster from './Poster.svelte';
	import { Resource } from './resource.svelte';
	import { returnTo, screens } from './screens.svelte';
	import { store } from './store.svelte';
	import { pickEpisodes, targetUploads } from './uploads.svelte';
	import UploadStatus from './UploadStatus.svelte';
	import WatchButton from './WatchButton.svelte';

	const { id, number, onclose, ...rest }: { id: number; number: number; onclose(): void; [key: string]: unknown } = $props();

	const loaded = new Resource(async () => {
		const [show, season, [view]] = await Promise.all([
			getTv(id),
			getSeason(id, number),
			getViews({ type: 'tv', id, season: number, limit: 1 }).catch(() => []),
		]);
		return { show, season, view, episode: await episodeToWatch(id, view, season) };
	});

	const show = $derived(loaded.value?.show);
	const offered = $derived(loaded.value?.episode);
	const season = $derived(loaded.value?.season);
	const hasUploads = $derived(!!season?.episodes?.some(episode => episode.upload));

	function openEpisode(episode: KinoEpisode): void {
		screens.push({ kind: 'episode', id, season: number, episode: episode.episode_number });
	}
</script>

<Detail
	title={season?.name ?? ''}
	context={show?.name}
	oncontext={() => returnTo({ kind: 'show', id })}
	imagePath={season?.poster_path}
	backdropPath={show?.backdrop_path}
	date={season?.air_date}
	dateKind="aired"
	overview={season?.overview ?? null}
	loaded={!!season}
	error={loaded.error}
	refreshing={loaded.loading}
	onrefresh={() => loaded.load()}
	{onclose}
	{...rest}
>
	{#snippet bar()}
		{#if store.options.upload}
			<IconButton icon={upload} label={text('kino.mobile.upload_episodes')} ontap={() => pickEpisodes(id, number)} />
		{/if}
	{/snippet}

	{#snippet actions()}
		{#if show && offered}
			<WatchButton
				progress={loaded.value?.view}
				detail="{text('kino.episode_number', { number: offered.episode_number })}, {offered.name}"
				ontap={() => watchEpisode(show, number, offered.episode_number)}
			/>
		{/if}
		{#if season && !hasUploads}
			<AddToLibrary target={{ type: 'season', id, season: number }} canUpload />
		{:else if season}
			<OfflineButton target={{ type: 'season', id, season: number }} name={season.name} margin="8 8 0 8" />
			<UploadStatus margin="16 16 0 16" shown={targetUploads({ type: 'season', id, season: number })} />
		{/if}
	{/snippet}

	<label class="heading" text={text('kino.episodes')} />
	{#each season?.episodes ?? [] as episode (episode.episode_number)}
		{const progress = $derived(viewProgress(episode.progress))}
		<gridLayout rows="auto" columns="*, auto" class="episode">
			<gridLayout
				col="0"
				rows="auto"
				columns="auto, *"
				opacity={episode.upload ? 1 : 0.6}
				ontap={() =>
					episode.upload && show ? attempt(() => watchEpisode(show, number, episode.episode_number)) : openEpisode(episode)}
			>
				<Poster col="0" path={episode.still_path} type="still" size="w300" width={128} marginRight={14}>
					{#if episode.upload}
						<gridLayout class="play" horizontalAlignment="center" verticalAlignment="middle">
							<Icon icon={play} size={14} horizontalAlignment="center" verticalAlignment="middle" />
						</gridLayout>
					{/if}
					{#if progress}
						<ProgressBar value={progress} verticalAlignment="bottom" margin="0 6 6 6" />
					{/if}
				</Poster>
				<stackLayout col="1" verticalAlignment="middle">
					<label class="subtle" text={text('kino.episode_number', { number: episode.episode_number })} />
					<label text={episode.name} textWrap maxLines={2} />
					<label class="subtle" text={formatDay(episode.air_date)} />
				</stackLayout>
			</gridLayout>
			<IconButton
				col="1"
				icon={episode.upload || !store.options.upload ? circleInfo : upload}
				label={text('kino.open_episode')}
				ontap={() => openEpisode(episode)}
			/>
		</gridLayout>
	{:else}
		<label class="subtle none" text={text('kino.no_episodes')} textWrap />
	{/each}
</Detail>

<style>
	.episode {
		padding: 6 4 6 16;
	}

	.play {
		width: 32;
		height: 32;
		border-radius: 16;
		background-color: var(--bg-elevated);
	}

	.none {
		margin: 0 16;
	}
</style>
