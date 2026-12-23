import { text } from '@axium/client';
import { progressToast, toast, type ProgressToast } from '@axium/client/toast';
import type { KinoUpload } from '../common.js';
import { uploadEpisode, uploadMovie } from './api.js';
import { isMediaFile, resolveEpisodes, seasonTarget, showTarget, type LocatedFile, type PendingEpisode } from './files.js';

/**
 * Show an upload's progress in its own toast, then toast the outcome.
 * Returns the upload's result when it succeeded so callers can update their state.
 */
async function toastUpload<T>(message: string, upload: (status: ProgressToast) => Promise<T>): Promise<T | undefined> {
	using status = progressToast(message);

	try {
		const result = await upload(status);
		void toast('success', text('kino.upload_success'));
		return result;
	} catch (e) {
		if (e instanceof DOMException && e.name == 'AbortError') void toast('info', text('kino.upload_cancelled'));
		else void toast('error', e);
	}
}

export function uploadMovieFile(file: File, id: number): Promise<KinoUpload | undefined> {
	return toastUpload(text('kino.uploading', { name: file.name }), ({ signal, progress }) =>
		uploadMovie(file, id, { signal, onProgress: progress })
	);
}

export function uploadEpisodeFile(file: File, id: number, season: number, episode: number): Promise<KinoUpload | undefined> {
	return toastUpload(text('kino.uploading', { name: file.name }), ({ signal, progress }) =>
		uploadEpisode(file, id, season, episode, { signal, onProgress: progress })
	);
}

/**
 * Recursively resolve dragged filesystem entries into files, remembering where each one came from.
 *
 * Dropped files have no `webkitRelativePath`, so the equivalent path is built while walking.
 */
async function collectDropped(entries: Iterable<FileSystemEntry>, directories: string[] = []): Promise<LocatedFile<File>[]> {
	const files: LocatedFile<File>[] = [];

	for (const entry of entries) {
		if (entry.isDirectory) {
			const reader = (entry as FileSystemDirectoryEntry).createReader();

			// `readEntries` returns a limited number of entries at a time and an empty batch when done
			const read = () => new Promise(reader.readEntries.bind(reader));
			for (let batch = await read(); batch.length; batch = await read())
				files.push(...(await collectDropped(batch, [...directories, entry.name])));
		} else {
			const file = await new Promise((entry as FileSystemFileEntry).file.bind(entry));
			files.push({ file, directories });
		}
	}

	return files;
}

/**
 * Anything that isn't a container we accept — subtitles, artwork, `.nfo` files — is dropped silently,
 * since whole season directories are usually full of them.
 */
function onlyMedia(files: LocatedFile<File>[]): LocatedFile<File>[] {
	return files.filter(({ file }) => isMediaFile(file));
}

/**
 * Upload episodes one at a time, reporting the overall progress in bytes.
 * The upload can be cancelled from the progress toast, which leaves already finished uploads in place.
 *
 * Returns how many were uploaded so callers know whether anything needs refreshing.
 */
async function uploadAll(id: number, uploads: PendingEpisode<File>[]): Promise<number> {
	const totalBytes = uploads.reduce((total, { file }) => total + file.size, 0);
	let uploadedBytes = 0,
		count = 0;

	const message =
		uploads.length == 1
			? text('kino.uploading', { name: uploads[0].file.name })
			: text('kino.uploading_many', { count: uploads.length });

	await toastUpload(message, async ({ signal, progress }) => {
		for (const { file, season, episode } of uploads) {
			await uploadEpisode(file, id, season, episode, {
				signal,
				onProgress: uploaded => progress(uploadedBytes + uploaded, totalBytes, uploads.length > 1 ? file.name : undefined),
			});
			uploadedBytes += file.size;
			count++;
		}
	});

	return count;
}

/**
 * Resolve every dropped file to an episode, then upload them.
 * Nothing is uploaded when a file can't be resolved, so a typo doesn't leave a half-finished drop behind.
 */
async function uploadDropped(id: number, files: LocatedFile<File>[], resolve: Parameters<typeof resolveEpisodes>[1]): Promise<number> {
	const media = onlyMedia(files);

	if (!media.length) {
		void toast('error', text('kino.no_media_files'));
		return 0;
	}

	const { uploads, invalid } = resolveEpisodes(media, resolve);

	if (invalid.size) {
		for (const [reason, names] of invalid) void toast('error', text(reason, { names: names.join(', ') }));
		return 0;
	}

	return await uploadAll(id, uploads);
}

/** Handle a drop on a show page: `S01E07.mkv`, or `E07.mkv`/`07.mkv` inside an `S01`/`01` directory. */
export async function uploadShowDrop(entries: Iterable<FileSystemEntry>, id: number): Promise<number> {
	return await uploadDropped(id, await collectDropped(entries), showTarget);
}

/** Handle a drop on a season page: `E07.mkv`, `07.mkv`, or `S01E07.mkv` for this season. */
export async function uploadSeasonDrop(entries: Iterable<FileSystemEntry>, id: number, season: number): Promise<number> {
	return await uploadDropped(id, await collectDropped(entries), seasonTarget(season));
}

/**
 * The single file dropped on a movie or episode page.
 * The name is irrelevant here since the target is already known.
 */
async function droppedFile(entries: Iterable<FileSystemEntry>): Promise<File | undefined> {
	const media = onlyMedia(await collectDropped(entries));

	if (!media.length) {
		void toast('error', text('kino.no_media_files'));
		return;
	}

	if (media.length > 1) {
		void toast('error', text('kino.one_file_only'));
		return;
	}

	return media[0].file;
}

export async function uploadMovieDrop(entries: Iterable<FileSystemEntry>, id: number): Promise<KinoUpload | undefined> {
	const file = await droppedFile(entries);
	return file && (await uploadMovieFile(file, id));
}

export async function uploadEpisodeDrop(
	entries: Iterable<FileSystemEntry>,
	id: number,
	season: number,
	episode: number
): Promise<KinoUpload | undefined> {
	const file = await droppedFile(entries);
	return file && (await uploadEpisodeFile(file, id, season, episode));
}
