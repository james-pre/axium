import { fetchAPI, origin, prefix, token } from '@axium/client/requests';
import { uploadChunked, type ProgressHandler } from '@axium/client/uploads';
import type ByteSize from '@james-pre/byte-size';
import type * as kt from 'kinotool';
import { prettifyError } from 'zod';
import type {
	ImageSize,
	ImageType,
	KinoAddOptions,
	KinoDownload,
	KinoDownloadInit,
	KinoEpisode,
	KinoFailedRemux,
	KinoMediaTarget,
	KinoMovie,
	KinoSearchPick,
	KinoSearchResults,
	KinoSeason,
	KinoStats,
	KinoTimedView,
	KinoView,
	KinoViewFilter,
	KinoViewInit,
} from '../common.js';
import { KinoUpload, targetsOverlap } from '../common.js';
import { mediaTypeOf, type UploadFile } from './files.js';
import { pendingView, pendingViews } from './progress.js';

/** Build an absolute URL for one of kino's `/raw` endpoints */
function raw(suffix: string): URL {
	if (prefix[0] == '/') return new URL('/raw/kino/' + suffix, origin);
	const url = new URL(prefix);
	url.pathname = '/raw/kino/' + suffix;
	return url;
}

/**
 * The URL for a TMDB image path, e.g. `poster_path`.
 * Query values are JSON-encoded since the server parses search parameters as JSON.
 */
export function imageURL(path: string | null | undefined, type: ImageType, size?: ImageSize): string | undefined {
	if (!path) return undefined;

	// TMDB paths already start with a slash
	const url = new URL('/raw/image' + path, origin);
	url.searchParams.set('type', JSON.stringify(type));
	if (size) url.searchParams.set('size', JSON.stringify(size));
	return url.href;
}

/** The URL of subtitles as a WebVTT file */
export function subtitlesURL(id: string): string {
	return raw('subtitles/' + id).href;
}

/**
 * The URL a movie's file is served from.
 * `download` asks for the original upload as an attachment rather than the playback copy.
 */
export function movieDataURL(id: number, download: boolean = false): string {
	const url = raw('movies/' + id);
	if (download) url.searchParams.set('download', '');
	return url.href;
}

export function episodeDataURL(id: number, season: number, episode: number, download: boolean = false): string {
	const url = raw(`tv/${id}/${season}/${episode}`);
	if (download) url.searchParams.set('download', '');
	return url.href;
}

export async function searchMedia(query: string, type?: 'movie' | 'tv'): Promise<KinoSearchResults> {
	return await fetchAPI('POST', 'kino/search', { query, type });
}

/** What the current user recently opened from search, most recent first */
export async function getRecentSearches(): Promise<KinoSearchResults> {
	return await fetchAPI('GET', 'kino/search/recent');
}

/** Remember that the current user opened a movie or show from search */
export async function recordSearchPick(pick: KinoSearchPick): Promise<void> {
	await fetchAPI('PUT', 'kino/search/recent', pick);
}

/** How big the library is and how much space it takes up */
export async function getStats(): Promise<KinoStats> {
	return await fetchAPI('GET', 'kino/stats');
}

/** All movies that have been uploaded */
export async function getUploadedMovies(): Promise<KinoMovie[]> {
	return await fetchAPI('GET', 'kino/movies');
}

export async function getMovie(id: number): Promise<KinoMovie> {
	return await fetchAPI('GET', 'kino/movies/:id', undefined, String(id));
}

/** All TV shows with at least one uploaded episode */
export async function getUploadedShows(): Promise<kt.Tv[]> {
	return await fetchAPI('GET', 'kino/tv');
}

export async function getTv(id: number): Promise<kt.Tv> {
	return await fetchAPI('GET', 'kino/tv/:id', undefined, String(id));
}

/** An episode with how far it was watched, including what the server doesn't have yet */
function withPendingProgress(id: number, episode: KinoEpisode): KinoEpisode {
	const pending = pendingView({ type: 'tv', id, season: episode.season_number, episode: episode.episode_number });
	return pending ? { ...episode, progress: { position: pending.position, duration: pending.duration } } : episode;
}

export async function getSeason(id: number, season: number): Promise<KinoSeason> {
	const loaded = await fetchAPI('GET', 'kino/tv/:id/season/:season', undefined, String(id), String(season));
	return { ...loaded, episodes: loaded.episodes?.map(episode => withPendingProgress(id, episode)) };
}

export async function getEpisode(id: number, season: number, episode: number): Promise<KinoEpisode> {
	const args = [String(id), String(season), String(episode)] as const;
	return withPendingProgress(id, await fetchAPI('GET', 'kino/tv/:id/season/:season/episode/:episode', undefined, ...args));
}

/** The episodes either side of the one being watched, so viewers can move through a show without going back to the season page. */
export async function getAdjacentEpisodes(
	show: kt.Tv,
	season: number,
	episode: number
): Promise<{ previous?: KinoEpisode; next?: KinoEpisode }> {
	const numbers = [...new Set([...(show.seasons ?? []).map(s => s.season_number), season])].sort((a, b) => a - b);

	const loaded = new Map<number, Promise<KinoEpisode[]>>();

	const _seasons = (number: number): Promise<KinoEpisode[]> =>
		getSeason(show.id, number)
			.then(s => s.episodes ?? [])
			.catch(() => []);

	async function find(step: -1 | 1): Promise<KinoEpisode | undefined> {
		const current = await loaded.getOrInsertComputed(season, _seasons);
		const at = current.findIndex(e => e.episode_number == episode);

		if (at >= 0 && current[at + step]) return current[at + step];

		for (let i = numbers.indexOf(season) + step; i >= 0 && i < numbers.length; i += step) {
			const episodes = await loaded.getOrInsertComputed(numbers[i], _seasons);
			const neighbor = step < 0 ? episodes.at(-1) : episodes[0];
			if (neighbor) return neighbor;
		}
	}

	const [previous, next] = await Promise.all([find(-1), find(1)]);
	return { previous, next };
}

async function viewOf({ viewedAt, position, duration, ...target }: KinoTimedView): Promise<KinoView> {
	const progress = { viewedAt, position, duration };
	if (target.type == 'movie') return { type: 'movie', ...progress, movie: await getMovie(target.id) };
	const [show, episode] = await Promise.all([getTv(target.id), getEpisode(target.id, target.season, target.episode)]);
	return { type: 'tv', ...progress, show, episode };
}

function matchesFilter(view: KinoTimedView, { type, id, season }: KinoViewFilter): boolean {
	if ((type && view.type != type) || (id !== undefined && view.id != id)) return false;
	return season === undefined || (view.type == 'tv' && view.season == season);
}

/** Recently watched items, most recent first */
export async function getViews(filter: KinoViewFilter & { type: 'movie' }): Promise<(KinoView & { type: 'movie' })[]>;
export async function getViews(filter: KinoViewFilter & { type: 'tv' }): Promise<(KinoView & { type: 'tv' })[]>;
export async function getViews(filter?: KinoViewFilter): Promise<KinoView[]>;
export async function getViews(filter: KinoViewFilter = {}): Promise<KinoView[]> {
	const views = await fetchAPI('GET', 'kino/views', filter);
	const pending = [...pendingViews().values()].filter(view => matchesFilter(view, filter));
	if (!pending.length) return views;

	const loaded = await Promise.allSettled(pending.map(viewOf));
	const all = [...loaded.flatMap(result => (result.status == 'fulfilled' ? result.value : [])), ...views];
	const isListed = new Set<string>();

	return all
		.sort((first, second) => second.viewedAt.getTime() - first.viewedAt.getTime())
		.filter(view => {
			// Shows are only listed once, unless the list is about one of them
			const { season_number, episode_number } = view.type == 'tv' ? view.episode : {};
			const key = view.type == 'movie' ? `movie-${view.movie.id}` : `tv-${view.show.id}`;
			const fullKey = filter.id === undefined ? key : [key, season_number, episode_number].join('-');
			return !isListed.has(fullKey) && isListed.add(fullKey);
		})
		.slice(0, filter.limit);
}

/**
 * Record a view while the page is going away.
 *
 * `keepalive` lets the request outlive the document; a normal fetch is cancelled on unload.
 * `navigator.sendBeacon` can't be used here — it is POST-only and can't set the Authorization header.
 */
export function recordViewClosing(init: KinoViewInit): void {
	const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json' };
	if (token) headers.Authorization = 'Bearer ' + token;

	// Nothing can act on a failure at this point, so errors are dropped
	void fetch(prefix + 'kino/views', {
		method: 'PUT',
		headers,
		body: JSON.stringify(init),
		keepalive: true,
	}).catch(() => {});
}

/** Delete a movie's upload and its files. Administrators only. */
export async function deleteMovieUpload(id: number): Promise<KinoUpload> {
	return await fetchAPI('DELETE', 'kino/movies/:id', undefined, String(id));
}

/** Delete an episode's upload and its files. Administrators only. */
export async function deleteEpisodeUpload(id: number, season: number, episode: number): Promise<KinoUpload> {
	return await fetchAPI('DELETE', 'kino/tv/:id/season/:season/episode/:episode', undefined, String(id), String(season), String(episode));
}

export interface UploadOptions {
	onProgress?: ProgressHandler;
	signal?: AbortSignal;
}

async function _upload(
	endpoint: URL,
	token: string,
	maxTransferSize: ByteSize,
	file: UploadFile,
	options: UploadOptions
): Promise<KinoUpload> {
	const result = await uploadChunked({
		endpoint,
		token,
		stream: file.stream(),
		itemSize: file.size,
		maxTransferSize,
		onProgress: options.onProgress,
		signal: options.signal,
	});

	try {
		return KinoUpload.parse(result);
	} catch (e: any) {
		throw prettifyError(e);
	}
}

/**
 * Upload a movie file.
 * When `id` is omitted the server resolves the movie from the file name.
 */
export async function uploadMovie(file: UploadFile, id?: number, options: UploadOptions = {}): Promise<KinoUpload> {
	options.onProgress?.(0, file.size);

	const { max_transfer_size, token } = await fetchAPI('PUT', 'kino/movies/upload', {
		id,
		name: file.name,
		size: file.size,
		type: mediaTypeOf(file),
		hash: null,
	});

	return await _upload(raw('movies/upload'), token, max_transfer_size, file, options);
}

export async function uploadEpisode(
	file: UploadFile,
	id: number,
	season: number,
	episode: number,
	options: UploadOptions = {}
): Promise<KinoUpload> {
	options.onProgress?.(0, file.size);

	const { max_transfer_size, token } = await fetchAPI(
		'PUT',
		'kino/tv/:id/upload',
		{ season, episode, name: file.name, size: file.size, type: mediaTypeOf(file), hash: null },
		String(id)
	);

	return await _upload(raw(`tv/${id}/upload`), token, max_transfer_size, file, options);
}

/** How the current user can add to the library */
export async function getAddOptions(): Promise<KinoAddOptions> {
	return await fetchAPI('OPTIONS', 'kino');
}

/** Downloads in progress, being seeded, or that failed */
export async function getDownloads(): Promise<KinoDownload[]> {
	return await fetchAPI('GET', 'kino/downloads');
}

/** Have the server download a magnet link into the library */
export async function startDownload(init: KinoDownloadInit): Promise<KinoDownload> {
	return await fetchAPI('PUT', 'kino/downloads', init);
}

/** Cancel a download, stop seeding it, or dismiss its failure */
export async function cancelDownload(hash: string): Promise<KinoDownload> {
	return await fetchAPI('DELETE', 'kino/downloads/:hash', undefined, hash);
}

/** The error that stopped a file from being remuxed for playback, if it failed. Administrators only. */
export async function getFailedRemux(target: KinoMediaTarget): Promise<KinoFailedRemux | undefined> {
	const failed = await fetchAPI('GET', 'kino/remux');
	return failed.find(remux => targetsOverlap(remux.target, target));
}

/** Try a failed remux again. Administrators only. */
export async function retryRemux(target: KinoMediaTarget): Promise<void> {
	await fetchAPI('POST', 'kino/remux', target);
}

/** Pick which media file to download, when a torrent has more than one */
export async function selectDownloadFile(hash: string, index: number): Promise<KinoDownload> {
	return await fetchAPI('POST', 'kino/downloads/:hash/select', { index }, hash);
}
