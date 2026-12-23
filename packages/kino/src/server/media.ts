import { getConfig } from '@axium/core';
import * as io from 'ioium/node';
import * as kt from 'kinotool';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { mediaExtensions, mediaTypes, type KinoMediaTarget, type MediaExt } from '../common.js';

export { extensionForType, mediaExtensions, mediaTypes, type MediaExt } from '../common.js';

/** Path of a movie's files, without an extension */
export function moviePath(id: number): string {
	return join(getConfig('@axium/kino').data_dir, 'movie', id.toString());
}

/** Path of an episode's files, without an extension */
export function episodePath(id: number, season: number, episode: number): string {
	return join(getConfig('@axium/kino').data_dir, 'tv', id.toString(), season.toString(), episode.toString());
}

/** Path of a movie or episode's files, without an extension */
export function mediaPath(target: KinoMediaTarget): string {
	return target.type == 'movie' ? moviePath(target.id) : episodePath(target.id, target.season, target.episode);
}

/** Identifies a movie or episode, such as for a job */
export function targetKey(target: KinoMediaTarget): string {
	return target.type == 'movie' ? `movie/${target.id}` : `tv/${target.id}/${target.season}/${target.episode}`;
}

export interface ResolvedMedia {
	path: string;
	ext: MediaExt;
	type: string;
}

/**
 * Pick which of an item's files to serve.
 *
 * This deliberately ignores the `remux` config: it can be changed at any time, and files written under
 * an older setting still have to be served. Only what is actually on disk decides.
 *
 * Playback prefers the MP4, since browsers can seek it without reading the whole file.
 * Downloads prefer the original upload, which still has every audio track and subtitle.
 */
export function resolveMedia(base: string, download: boolean = false): ResolvedMedia | null {
	const order: MediaExt[] = download ? ['.mkv', '.mp4'] : ['.mp4', '.mkv'];

	for (const ext of order) {
		if (existsSync(base + ext)) return { path: base + ext, ext, type: mediaTypes[ext] };
	}

	return null;
}

/** Every file belonging to an item, including what a crash left behind */
export function mediaFiles(base: string): string[] {
	const files = [...mediaExtensions.map(ext => base + ext), base + '.mp4.part'].filter(existsSync);

	const directory = dirname(base);
	if (!existsSync(directory)) return files;
	const subtitles = readdirSync(directory).filter(name => name.startsWith(basename(base) + '.') && /\.vtt(\.part)?$/.test(name));
	return [...files, ...subtitles.map(name => join(directory, name))];
}

/** Remove all of an item's files. Returns the paths that were removed. */
export function removeMedia(base: string): string[] {
	const files = mediaFiles(base);
	for (const file of files) rmSync(file, { force: true });
	return files;
}

/**
 * Apply TMDB metadata to a freshly written file.
 *
 * Only Matroska is handled: `mkvpropedit` edits the header in place, so it finishes in milliseconds
 * regardless of file size. `kt.mp4.setFromMovie` would rewrite the entire container, and it runs
 * synchronously, so calling it here would block the event loop for as long as the copy takes.
 *
 * A remuxed MP4 still picks up the title through the remux's `-map_metadata`.
 *
 * @todo Tag directly-uploaded MP4s once kinotool can plan the rewrite the way `kt.remux.plan` does,
 * so ffmpeg can be spawned instead of run inline.
 */
export async function applyMetadata(path: string, ext: MediaExt, data: kt.Movie | kt.Episode): Promise<void> {
	if (ext != '.mkv') {
		io.debug('Kino: skipping metadata for', path, '(only Matroska can be tagged in place)');
		return;
	}

	try {
		if ('title' in data) await kt.mkv.setFromMovie(path, data);
		else await kt.mkv.setFromEpisode(path, data);

		// Browsers take the first audio track, which is often something they can't decode
		kt.mkv.setAacDefaultAudio(path, kt.mkv.getInfo(path));
	} catch (e: any) {
		// A file we can't tag is still playable, so don't fail the upload over it
		io.warn('Kino: could not write metadata to', path + ':', io.errorText(e));
	}
}
