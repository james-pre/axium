<script lang="ts">
	import { deleteMovieUpload, getMovie, getViews, movieDataURL } from '@axium/kino/client';
	import Detail from './Detail.svelte';
	import MediaActions from './MediaActions.svelte';
	import { watchMovie } from './play';
	import { Resource } from './resource.svelte';

	const { id, onclose, ...rest }: { id: number; onclose(): void; [key: string]: unknown } = $props();

	const loaded = new Resource(async () => {
		const [movie, [view]] = await Promise.all([getMovie(id), getViews({ type: 'movie', id, limit: 1 }).catch(() => [])]);
		return { movie, view };
	});

	const movie = $derived(loaded.value?.movie);
</script>

<Detail
	title={movie?.title ?? ''}
	imagePath={movie?.poster_path}
	backdropPath={movie?.backdrop_path}
	date={movie?.release_date}
	overview={movie?.overview ?? null}
	loaded={!!movie}
	error={loaded.error}
	refreshing={loaded.loading}
	onrefresh={() => loaded.load()}
	{onclose}
	{...rest}
>
	{#snippet actions()}
		{#if movie}
			<MediaActions
				upload={movie.upload}
				name={movie.title}
				dataURL={movieDataURL(id, true)}
				target={{ type: 'movie', id }}
				progress={loaded.value?.view}
				onwatch={() => watchMovie(movie, loaded.value?.view)}
				deleteUpload={() => deleteMovieUpload(id)}
			/>
		{/if}
	{/snippet}
</Detail>
