import ByteSize from '@james-pre/byte-size';
import byteSize from '@james-pre/byte-size/zod';
import * as z from 'zod';
import type { ImageSize, ImageType, KinoEpisode, KinoOfflineTarget } from '../common.js';
import { KinoMediaTarget, targetsOverlap } from '../common.js';
import { episodeDataURL, getEpisode, getMovie, getSeason, getTv, imageURL, movieDataURL } from './api.js';
import { getAudioTracks, getCues, getSubtitles } from './subtitles.js';

/** A movie or episode to keep on this device */
export const OfflineMedia = z.object({
	target: KinoMediaTarget,
	/** The name of the movie or episode */
	title: z.string(),
	/** The name of the show an episode is from */
	show: z.string().nullable(),
	/** The poster of the movie or show */
	poster: z.string().nullable(),
	size: byteSize(),
});
export interface OfflineMedia extends z.infer<typeof OfflineMedia> {}

export interface OfflineItem extends OfflineMedia {
	state: 'waiting' | 'downloading' | 'ready' | 'failed';
	/** How much of it is on this device */
	saved: ByteSize;
	/** What it is waiting for, or why it failed */
	detail?: string;
}

/** Keeps media on this device */
export interface OfflineBackend {
	/** Everything that is kept or will be, oldest first */
	list(): OfflineItem[];
	onChange(listener: () => void): () => void;
	/** Starts downloading media, trying again when that failed before. */
	add(media: OfflineMedia[]): Promise<void>;
	remove(targets: KinoMediaTarget[]): Promise<void>;
	/** How much more fits on this device */
	free(): Promise<ByteSize>;
	/** Saves a picture so it can be shown offline */
	saveImage(url: string): Promise<unknown>;
}

export function mediaTargetKey(target: KinoMediaTarget): string {
	return target.type == 'movie' ? `movie-${target.id}` : `tv-${target.id}-${target.season}-${target.episode}`;
}

/** Where the file for playing a movie or episode is */
export function targetDataURL(target: KinoMediaTarget): string {
	return target.type == 'movie' ? movieDataURL(target.id) : episodeDataURL(target.id, target.season, target.episode);
}

/** Whether a movie or episode is `target` or part of it */
export function isPartOf(media: KinoMediaTarget, target: KinoOfflineTarget): boolean {
	return target.type == 'show' ? media.type == 'episode' && media.id == target.id : targetsOverlap(media, target);
}

async function seasonEpisodes(id: number, season: number): Promise<KinoEpisode[]> {
	return (await getSeason(id, season)).episodes ?? [];
}

/** Finds the uploaded movie or episodes of `target`. */
export async function findOfflineMedia(target: KinoOfflineTarget): Promise<OfflineMedia[]> {
	const { id } = target;
	if (target.type == 'movie') {
		const { title, poster_path, upload } = await getMovie(id);
		return upload ? [{ target, title, show: null, poster: poster_path ?? null, size: ByteSize.from(upload.size) }] : [];
	}

	const show = await getTv(id);
	let episodes: KinoEpisode[];
	if (target.type == 'episode') episodes = [await getEpisode(id, target.season, target.episode)];
	else if (target.type == 'season') episodes = await seasonEpisodes(id, target.season);
	else episodes = (await Promise.all((show.seasons ?? []).map(season => seasonEpisodes(id, season.season_number)))).flat();

	return episodes.flatMap(({ upload, season_number: season, episode_number: episode, name }) =>
		upload
			? {
					target: { type: 'episode', id, season, episode },
					title: name,
					show: show.name,
					poster: show.poster_path ?? null,
					size: ByteSize.from(upload.size),
				}
			: []
	);
}

/** The sizes of pictures that pages show */
const imageSizes = {
	poster: ['w342', 'w185'],
	still: ['w300', 'w185'],
	backdrop: ['w780', 'w1280'],
} satisfies Partial<Record<ImageType, ImageSize[]>>;

/** Gets everything besides the file that is shown for a movie or episode, so all of it was saved once. */
export async function saveDetails(target: KinoMediaTarget, saveImage: OfflineBackend['saveImage']): Promise<void> {
	const images: [type: keyof typeof imageSizes, path?: string | null][] = [];

	if (target.type == 'movie') {
		const movie = await getMovie(target.id);
		images.push(['poster', movie.poster_path], ['backdrop', movie.backdrop_path]);
	} else {
		const { id, season: number } = target;
		const [show, season, episode] = await Promise.all([getTv(id), getSeason(id, number), getEpisode(id, number, target.episode)]);
		images.push(['poster', show.poster_path], ['backdrop', show.backdrop_path]);
		images.push(['poster', season.poster_path], ['still', episode.still_path]);
	}

	const [subtitles] = await Promise.all([getSubtitles(target), getAudioTracks(target)]);

	await Promise.allSettled([
		...subtitles.filter(track => track.available).map(track => getCues(track.id)),
		...images.flatMap(([type, path]) => imageSizes[type].map(size => path && saveImage(imageURL(path, type, size)!))),
	]);
}
