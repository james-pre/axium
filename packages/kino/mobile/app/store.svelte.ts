import { fetchAPI } from '@axium/client/requests';
import {
	getAddOptions,
	getRecentSearches,
	getStats,
	getTargetMedia,
	getUploadedMovies,
	getUploadedShows,
	getViews,
	mediaKey,
	pinnedDownloads,
	recentEntries,
	targetKey,
	type Media,
} from '@axium/kino/client';
import type { KinoAddOptions, KinoSearchResults, KinoStats, KinoView } from '@axium/kino/common';
import { downloads, watchDownloads } from '@axium/kino/downloads';
import { connectWhileOpen } from '@axium/mobile/sync';
import { SvelteMap } from 'svelte/reactivity';

export const store = $state<{
	movies: KinoSearchResults | null;
	shows: KinoSearchResults | null;
	views: KinoView[];
	searches: KinoSearchResults;
	stats: KinoStats | null;
	options: KinoAddOptions;
	user: { id: string; isAdmin: boolean } | null;
	/** Changes when the library or what was watched does, so open screens load again */
	version: number;
	/** Whether the player covers the app */
	playing: boolean;
}>({
	movies: null,
	shows: null,
	views: [],
	searches: [],
	stats: null,
	options: { upload: false, downloads: false, magnet: false },
	user: null,
	version: 0,
	playing: false,
});

let closeConnection: (() => void) | undefined;

/** Follows downloads while the app is open, if the server has them. */
function followDownloads(): void {
	if (!store.options.downloads || closeConnection) return;
	closeConnection = connectWhileOpen();
	void watchDownloads();
}

export function stopFollowing(): void {
	closeConnection?.();
	closeConnection = undefined;
}

/** Loads what the user may add and change, which stays the same for as long as the app is open. */
async function loadAccess(): Promise<void> {
	if (store.user) return;
	const [{ user }, options] = await Promise.all([fetchAPI('GET', 'session'), getAddOptions()]);
	store.user = { id: user.id, isAdmin: user.isAdmin };
	store.options = options;
	followDownloads();
}

export async function loadHistory(): Promise<void> {
	[store.views, store.searches] = await Promise.all([getViews(), getRecentSearches()]);
}

export async function loadLibrary(): Promise<void> {
	const [movies, shows] = await Promise.all([getUploadedMovies(), getUploadedShows()]);
	store.movies = movies.map(movie => ({ ...movie, type: 'movie' }));
	store.shows = shows.map(show => ({ ...show, type: 'tv' }));
}

export async function loadStats(): Promise<void> {
	store.stats = await getStats();
}

export async function load(): Promise<void> {
	await Promise.all([loadAccess(), loadLibrary(), loadHistory()]);
}

/** Loads everything on screen again after the library or what was watched changed. */
export async function refresh(): Promise<void> {
	store.version++;
	await Promise.all([loadLibrary(), loadHistory(), store.stats && loadStats()]);
}

/** Movies and shows for downloads that weren't searched for recently, by `mediaKey` */
const fetched = new SvelteMap<string, Media>();
const requested = new Set<string>();

/** Loads the titles of downloads in progress that aren't known yet. */
export function loadDownloadTitles(): void {
	const searched = new Set(store.searches.map(mediaKey));

	for (const { target } of pinnedDownloads(downloads.values())) {
		const key = targetKey(target);
		if (searched.has(key) || requested.has(key)) continue;
		requested.add(key);

		getTargetMedia(target).then(
			media => fetched.set(key, media),
			error => console.warn('Could not load the title of a download:', error)
		);
	}
}

export function recentSearchEntries() {
	return recentEntries(store.searches, pinnedDownloads(downloads.values()), fetched);
}
