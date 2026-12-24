<script lang="ts">
	import { text } from '@axium/client';
	import { deleteEpisodeUpload, episodeDataURL, getEpisode } from '@axium/kino/client';
	import { uploadEpisodeDrop, uploadEpisodeFile } from '@axium/kino/client/frontend';
	import { DropZone, MediaActions, MediaDetail } from '@axium/kino/components';

	const { data } = $props();

	const { show, season, episode } = $derived(data);

	const code = $derived(text('kino.episode_code', { season, episode: episode.episode_number }));

	let upload = $state(data.episode.upload);
</script>

<svelte:head>
	<title>{show.name} — {code}</title>
</svelte:head>

<DropZone
	label={text('kino.drop_episode')}
	enabled={!upload}
	onDrop={async entries => {
		const result = await uploadEpisodeDrop(entries, show.id, season, episode.episode_number);
		if (result) upload = result;
	}}
>
	<MediaDetail
		title={episode.name}
		imagePath={episode.still_path}
		imageType="still"
		backdropPath={show.backdrop_path}
		date={episode.air_date}
		dateKind="aired"
		overview={null}
	>
		{#snippet context()}
			<a href="/tv/{show.id}">{show.name}</a>
			·
			<a href="/tv/{show.id}/{season}">{code}</a>
		{/snippet}

		{#snippet actions()}
			<MediaActions
				bind:upload
				watchHref="/tv/{show.id}/{season}/{episode.episode_number}/watch"
				dataURL={episodeDataURL(show.id, season, episode.episode_number, true)}
				name={episode.name}
				target={{ type: 'episode', id: show.id, season, episode: episode.episode_number }}
				user={data.session?.user}
				canDelete={data.session?.user.isAdmin}
				uploadFile={file => uploadEpisodeFile(file, show.id, season, episode.episode_number)}
				refresh={async () => (await getEpisode(show.id, season, episode.episode_number)).upload}
				deleteUpload={() => deleteEpisodeUpload(show.id, season, episode.episode_number)}
			/>
		{/snippet}
	</MediaDetail>
</DropZone>
