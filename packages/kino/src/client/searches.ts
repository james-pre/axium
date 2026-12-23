import { text } from '@james-pre/locales';
import type { KinoDownload, KinoDownloadTarget, KinoSearchResults } from '../common.js';
import { getMovie, getTv } from './api.js';

export type Media = KinoSearchResults[number];

export interface RecentEntry {
	media: Media;
	download?: KinoDownload;
}

export function mediaTitle(media: Media): string {
	return media.type == 'movie' ? media.title : media.name;
}

/** When the movie was released or the show first aired */
export function mediaDate(media: Media): Date | null | undefined {
	return media.type == 'movie' ? media.release_date : media.first_air_date;
}

/** Release and air dates are days without a time, which are at midnight UTC. */
export function releaseYear(date: Date | null | undefined): string {
	return date ? String(date.getUTCFullYear()) : '';
}

export function formatDay(date: Date): string {
	return date.toLocaleDateString(undefined, { timeZone: 'UTC' });
}

export function mediaKey({ type, id }: Pick<Media, 'type' | 'id'>): string {
	return `${type}:${id}`;
}

/** The key of the movie or show a download is for */
export function targetKey(target: KinoDownloadTarget): string {
	return mediaKey({ type: target.type == 'movie' ? 'movie' : 'tv', id: target.id });
}

/** The season or episode a download is for */
export function targetLabel(target: KinoDownloadTarget): string | undefined {
	if (target.type == 'season') return text('kino.season', { number: target.season });
	if (target.type == 'episode') return text('kino.episode_code', { season: target.season, episode: target.episode });
}

/** The movie or show a download is for */
export async function getTargetMedia(target: KinoDownloadTarget): Promise<Media> {
	return target.type == 'movie' ? { ...(await getMovie(target.id)), type: 'movie' } : { ...(await getTv(target.id)), type: 'tv' };
}

/** Downloads that belong ahead of recent searches, newest first. Seeded ones are already in the library. */
export function pinnedDownloads(downloads: Iterable<KinoDownload>): KinoDownload[] {
	return Array.from(downloads)
		.filter(download => download.state != 'seeding')
		.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

/**
 * What to list as recently searched: media being downloaded, then what was searched for.
 * @param fetched Media for downloads that weren't searched for recently, by `mediaKey`
 */
export function recentEntries(items: KinoSearchResults, pinned: KinoDownload[], fetched: ReadonlyMap<string, Media>): RecentEntry[] {
	const searched = new Map(items.map(item => [mediaKey(item), item]));
	const downloading = new Set<string>();
	const entries: RecentEntry[] = [];

	for (const download of pinned) {
		const key = targetKey(download.target);
		const media = searched.get(key) ?? fetched.get(key);
		if (!media) continue;
		downloading.add(key);
		entries.push({ media, download });
	}

	for (const media of items) {
		if (!downloading.has(mediaKey(media))) entries.push({ media });
	}

	return entries;
}
