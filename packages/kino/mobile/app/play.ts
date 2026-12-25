import { episodeDataURL, getAdjacentEpisodes, getEpisode, getMovie, getTv, getViews, isResumable, movieDataURL } from '@axium/kino/client';
import type { KinoEpisode, KinoMovie, KinoProgress, KinoView, KinoViewTarget } from '@axium/kino/common';
import { text } from '@james-pre/locales';
import { navigate } from '@nativescript-community/svelte-native';
import { deviceFiles } from './offline';
import Player from './Player.svelte';
import { store } from './store.svelte';

type Show = Awaited<ReturnType<typeof getTv>>;

/** Something the player can show */
export interface Playable {
	src: string;
	title: string;
	subtitle?: string;
	target: KinoViewTarget;
	/** In seconds */
	start: number;
	/** The episodes before and after it, for shows */
	adjacent?: Promise<{ previous?: KinoEpisode; next?: KinoEpisode }>;
	/** Loads another episode of the same show */
	load?(episode: KinoEpisode): Promise<Playable>;
}

function startOf(progress?: Partial<KinoProgress> | null): number {
	return isResumable(progress) ? progress!.position! : 0;
}

async function loadEpisode(show: Show, season: number, number: number): Promise<Playable> {
	const episode = await getEpisode(show.id, season, number);
	if (!episode.upload) throw new Error(text('kino.not_uploaded'));

	return {
		src: deviceFiles.sourceOf({ type: 'episode', id: show.id, season, episode: number }) ?? episodeDataURL(show.id, season, number),
		title: episode.name,
		subtitle: `${show.name} ${text('kino.episode_code', { season, episode: number })}`,
		target: { type: 'tv', id: show.id, season, episode: number },
		start: startOf(episode.progress),
		adjacent: getAdjacentEpisodes(show, season, number),
		load: other => loadEpisode(show, other.season_number, other.episode_number),
	};
}

function open(item: Playable): void {
	if (store.playing) return;
	store.playing = true;
	navigate({ page: Player, props: { item }, animated: false });
}

export function watchMovie(movie: KinoMovie, progress?: Partial<KinoProgress> | null): void {
	open({
		src: deviceFiles.sourceOf({ type: 'movie', id: movie.id }) ?? movieDataURL(movie.id),
		title: movie.title,
		target: { type: 'movie', id: movie.id },
		start: startOf(progress),
	});
}

export async function watchEpisode(show: Show, season: number, number: number): Promise<void> {
	open(await loadEpisode(show, season, number));
}

/** Goes on with something from the recently watched list. */
export async function watchView(view: KinoView): Promise<void> {
	if (view.type == 'movie') return await watchTarget({ type: 'movie', id: view.movie.id });
	const { season_number: season, episode_number: episode } = view.episode;
	await watchTarget({ type: 'tv', id: view.show.id, season, episode });
}

/** Goes on with a movie or episode where the user stopped. */
export async function watchTarget(target: KinoViewTarget): Promise<void> {
	if (target.type == 'tv') return await watchEpisode(await getTv(target.id), target.season, target.episode);

	const { id } = target;
	const [movie, [latest]] = await Promise.all([getMovie(id), getViews({ type: 'movie', id, limit: 1 })]);
	if (!movie.upload) throw new Error(text('kino.not_uploaded'));
	watchMovie(movie, latest);
}
