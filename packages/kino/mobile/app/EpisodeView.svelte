<script lang="ts">
	import { deleteEpisodeUpload, episodeDataURL, getEpisode, getTv } from '@axium/kino/client';
	import { text } from '@james-pre/locales';
	import Detail from './Detail.svelte';
	import MediaActions from './MediaActions.svelte';
	import { watchEpisode } from './play';
	import { Resource } from './resource.svelte';
	import { returnTo } from './screens.svelte';

	const {
		id,
		season,
		number,
		onclose,
		...rest
	}: { id: number; season: number; number: number; onclose(): void; [key: string]: unknown } = $props();

	const loaded = new Resource(async () => {
		const [show, episode] = await Promise.all([getTv(id), getEpisode(id, season, number)]);
		return { show, episode };
	});

	const show = $derived(loaded.value?.show);
	const episode = $derived(loaded.value?.episode);
	const code = text('kino.episode_code', { season, episode: number });
</script>

<Detail
	title={episode?.name ?? ''}
	context={show && `${show.name} ${code}`}
	oncontext={() => returnTo({ kind: 'season', id, season })}
	imagePath={episode?.still_path}
	imageType="still"
	backdropPath={show?.backdrop_path}
	date={episode?.air_date}
	dateKind="aired"
	loaded={!!episode}
	error={loaded.error}
	refreshing={loaded.loading}
	onrefresh={() => loaded.load()}
	{onclose}
	{...rest}
>
	{#snippet actions()}
		{#if show && episode}
			<MediaActions
				upload={episode.upload}
				name="{show.name} {code}"
				dataURL={episodeDataURL(id, season, number, true)}
				target={{ type: 'episode', id, season, episode: number }}
				progress={episode.progress}
				onwatch={() => watchEpisode(show, season, number)}
				deleteUpload={() => deleteEpisodeUpload(id, season, number)}
			/>
		{/if}
	{/snippet}
</Detail>
