<script lang="ts">
	import { text } from '@axium/client';
	import { Video } from '@axium/client/components';
	import { MediaState } from '@axium/client/reactive';
	import { movieDataURL, subtitlesURL } from '@axium/kino/client';
	import { SubtitlesMenu } from '@axium/kino/components';
	import { SubtitlesState } from '@axium/kino/subtitles';
	import { trackWatch } from '@axium/kino/watch';

	const { data } = $props();

	const { movie, upload } = $derived(data);

	const media = new MediaState();
	const subtitles = new SubtitlesState({ type: 'movie', id: data.movie.id }, data.session!.userId);
	const { selected } = $derived(subtitles);

	trackWatch({ media, target: { type: 'movie', id: data.movie.id }, resumeFrom: data.view?.position });
</script>

<svelte:head>
	<title>{text('page.kino.watch_title', { name: movie.title })}</title>
</svelte:head>

<div class="watch">
	<a class="subtle" href="/movies/{movie.id}">{movie.title}</a>
	<Video
		{media}
		src={movieDataURL(movie.id)}
		size={upload.size}
		type={upload.type}
		name={movie.title}
		subtitles={selected && { src: subtitlesURL(selected.id), label: subtitles.labels.get(selected) ?? '', language: selected.language }}
	>
		{#snippet extraControls()}
			<SubtitlesMenu {subtitles} user={data.session!.user} />
		{/snippet}
	</Video>
</div>

<style>
	.watch {
		display: flex;
		flex-direction: column;
		gap: 0.5em;
		height: 80vh;
		min-height: 0;
	}
</style>
