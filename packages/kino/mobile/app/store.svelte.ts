import { fetchAPI } from '@axium/client/requests';
import type { SyncStore } from '@axium/client/sync';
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
	queueViews,
	recentEntries,
	targetKey,
	type Media,
} from '@axium/kino/client';
import type { KinoAddOptions, KinoSearchResults, KinoStats, KinoView } from '@axium/kino/common';
import { downloads, watchDownloads } from '@axium/kino/downloads';
import { offline } from '@axium/kino/offline';
import type { AccountInfo } from '@axium/mobile/account';
import { saveAccountResponses } from '@axium/mobile/savedResponses';
import { accountChangeQueue, connectWhileOpen } from '@axium/mobile/sync';
import { SvelteMap } from 'svelte/reactivity';
import { openDeviceFiles } from './offline';
import { saveRecent } from './widget';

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

/** Endpoints whose responses are only right at the time */
const neverSaved = ['kino/downloads', 'kino/remux'];

function isSaved(endpoint: string): boolean {
	if (endpoint == 'session' || endpoint == 'users/:id/preferences/:appId') return true;
	return endpoint.startsWith('kino') && !neverSaved.some(name => endpoint.startsWith(name));
}

let queue: SyncStore;

let userId = '';

/** Uses what is saved on the device for an account. This has to happen before anything is loaded. */
export function openStore(account: AccountInfo): void {
	({ userId } = account);
	saveAccountResponses(account, isSaved);
	queue = accountChangeQueue(account);
	queueViews(queue);
	offline.use(openDeviceFiles(account));
}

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
	saveRecent(userId, store.views).catch(error => console.warn('Could not save what was watched last:', error));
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
	await queue.flush();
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
