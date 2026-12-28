import {
	isMediaFile,
	resolveEpisodes,
	seasonTarget,
	showTarget,
	uploadEpisode,
	uploadMovie,
	type Media,
	type PendingEpisode,
	type UploadOptions,
} from '@axium/kino/client';
import { targetsOverlap, type KinoDownloadTarget } from '@axium/kino/common';
import { pickFiles, type PickedFile } from '@axium/mobile/files';
import { requestNotificationPermission } from '@axium/mobile/notifications';
import { showTransfer } from '@axium/mobile/transfers';
import { errorMessage, showMessage, toast } from '@axium/mobile/ui';
import ByteSize from '@james-pre/byte-size';
import { text } from '@james-pre/locales';
import { Utils } from '@nativescript/core';
import { refresh } from './store.svelte';

export interface Upload {
	label: string;
	targets: KinoDownloadTarget[];
	uploaded: ByteSize;
	total: ByteSize;
	started: boolean;
	controller: AbortController;
}

interface UploadPart {
	file: PickedFile;
	target: KinoDownloadTarget;
	send(options: UploadOptions): Promise<unknown>;
}

/** Videos another app shared, until the user chooses what they are of */
export const shared = $state<{ files: PickedFile[] }>({ files: [] });

/** Uploads in the order they were added, which run one at a time */
export const uploads = $state<Upload[]>([]);

let running = Promise.resolve();

export function targetUploads(target: KinoDownloadTarget): Upload[] {
	return uploads.filter(upload => upload.targets.some(other => targetsOverlap(other, target)));
}

/** Uploads of any of a show's episodes */
export function showUploads(id: number): Upload[] {
	return uploads.filter(upload => upload.targets.some(target => target.type != 'movie' && target.id == id));
}

export function cancelUpload(upload: Upload): void {
	upload.controller.abort(new DOMException('The upload was cancelled', 'AbortError'));
	if (!upload.started) uploads.splice(uploads.indexOf(upload), 1);
}

async function run(upload: Upload, parts: UploadPart[]): Promise<void> {
	const { signal } = upload.controller;
	if (signal.aborted) return;
	upload.started = true;

	const transfer = showTransfer(upload.label, () => cancelUpload(upload));
	let finished = 0;

	try {
		for (const { file, send } of parts) {
			await send({
				signal,
				onProgress(uploaded) {
					upload.uploaded = ByteSize.from(finished + uploaded);
					transfer.update(upload.uploaded, upload.total);
				},
			});
			finished += file.size;
		}
		toast(text('kino.upload_success'));
	} catch (thrown) {
		toast(signal.aborted ? text('kino.upload_cancelled') : errorMessage(thrown));
	} finally {
		transfer.end();
		uploads.splice(uploads.indexOf(upload), 1);
	}

	if (finished) await refresh().catch(thrown => console.warn('Could not refresh the library:', thrown));
}

function start(parts: UploadPart[]): void {
	uploads.push({
		label:
			parts.length == 1 ? text('kino.uploading', { name: parts[0].file.name }) : text('kino.uploading_many', { count: parts.length }),
		targets: parts.map(part => part.target),
		uploaded: ByteSize.from(0),
		total: ByteSize.from(parts.reduce((total, { file }) => total + file.size, 0)),
		started: false,
		controller: new AbortController(),
	});
	const upload = uploads.at(-1)!;
	running = running.then(() => run(upload, parts));
}

/** Lets the user pick videos, throwing when there are none that can be uploaded. */
async function pickMedia(multiple: boolean): Promise<PickedFile[]> {
	const files = shared.files.length ? shared.files : await pickFiles({ types: ['video/*', 'application/x-matroska'], multiple });
	shared.files = [];
	if (!files.length) return [];

	const media = files.filter(isMediaFile);
	if (!media.length) throw new Error(text('kino.mobile.no_media_files'));

	const activity = Utils.android.getCurrentActivity();
	if (activity) await requestNotificationPermission(activity);
	return media;
}

/** The title in a video's file name, for searching for what it is of */
export function titleIn({ name }: PickedFile): string {
	const words = name.replace(/\.[^.]+$/, '').replaceAll(/[._]+/g, ' ');
	return words.split(/[([\]]|\b(?:(?:19|20)\d\d|s\d+ ?e\d+|season|\d{3,4}p)\b/i)[0].trim();
}

/** Uploads what another app shared as a movie, or as episodes of a show. */
export async function uploadShared({ type, id }: Pick<Media, 'type' | 'id'>): Promise<void> {
	const { files } = shared;
	if (type == 'movie') return await pickUpload({ type, id });
	if (await pickEpisodes(id)) return;
	shared.files = files;
	toast(text('kino.mobile.choose_episode'));
}

/** Lets the user pick the file for a movie or episode and uploads it. */
export async function pickUpload(target: KinoDownloadTarget & { type: 'movie' | 'episode' }): Promise<void> {
	const [file] = await pickMedia(false);
	if (!file) return;

	const send =
		target.type == 'movie'
			? (options: UploadOptions) => uploadMovie(file, target.id, options)
			: (options: UploadOptions) => uploadEpisode(file, target.id, target.season, target.episode, options);
	start([{ file, target, send }]);
}

/**
 * Lets the user pick any number of episodes, which are matched by their names, and uploads them.
 * @returns whether the names were clear
 */
export async function pickEpisodes(id: number, season?: number): Promise<boolean> {
	const files = await pickMedia(true);
	if (!files.length) return true;

	const { uploads: episodes, invalid } = resolveEpisodes(
		files.map(file => ({ file, directories: [] })),
		season === undefined ? showTarget : seasonTarget(season)
	);

	if (invalid.size) {
		const reasons = invalid.entries().map(([reason, names]) => text(reason as any, { names: names.join(', ') }));
		await showMessage([...reasons].join('\n\n'));
		return false;
	}

	start(
		episodes.map(({ file, season, episode }: PendingEpisode<PickedFile>) => ({
			file,
			target: { type: 'episode', id, season, episode },
			send: options => uploadEpisode(file, id, season, episode, options),
		}))
	);
	return true;
}
