import { mediaTargetKey, OfflineMedia, targetDataURL, type OfflineBackend, type OfflineItem } from '@axium/kino/client';
import type { KinoMediaTarget } from '@axium/kino/common';
import { token } from '@axium/client/requests';
import type { AccountInfo } from '@axium/mobile/account';
import { readJSON, writeJSON } from '@axium/mobile/files';
import { saveImage } from '@axium/mobile/images';
import { longArray } from '@axium/mobile/native';
import ByteSize from '@james-pre/byte-size';
import { text } from '@james-pre/locales';
import { Application, ApplicationSettings, knownFolders, path, Utils } from '@nativescript/core';
import * as z from 'zod';

const KeptMedia = OfflineMedia.extend({
	/** Identifies the download in Android's download manager */
	download: z.number().nullable(),
	isReady: z.boolean(),
});
interface KeptMedia extends z.infer<typeof KeptMedia> {}

type Progress = Pick<OfflineItem, 'state' | 'saved' | 'detail'> & { size?: ByteSize };

const ownerKey = 'offline.owner';
const wifiKey = 'offline.wifi_only';

/** How often the progress of downloads is read */
const updateInterval = Temporal.Duration.from({ seconds: 1 });

/** Whether media is only downloaded with connections that don't have a limited amount of data */
export function isWifiOnly(): boolean {
	return ApplicationSettings.getBoolean(wifiKey, true);
}

/** Keeps media in the app's files, using Android's download manager so downloads go on while the app is closed. */
export class DeviceFiles implements OfflineBackend {
	private media: KeptMedia[] = [];
	private progress = new Map<string, Progress>();
	private readonly listeners = new Set<() => void>();
	private readonly listPath = path.join(knownFolders.documents().path, 'offline.json');
	private readonly folder: java.io.File;
	private timer?: ReturnType<typeof setInterval>;

	constructor(account: AccountInfo) {
		this.folder = new java.io.File(Utils.android.getApplicationContext().getExternalFilesDir(null!), 'offline');
		this.folder.mkdirs();

		try {
			this.media = KeptMedia.array().parse(readJSON(this.listPath) ?? []);
		} catch (error) {
			console.warn('Ignoring the invalid list of offline media:', error);
		}

		const owner = `${account.userId}@${account.server}`;
		if (ApplicationSettings.getString(ownerKey, owner) != owner) void this.remove(this.media.map(({ target }) => target));
		ApplicationSettings.setString(ownerKey, owner);

		this.update();
		Application.on(Application.resumeEvent, () => this.update());
		Application.on(Application.suspendEvent, () => this.stopTimer());
	}

	private get manager(): android.app.DownloadManager {
		const { DownloadManager } = android.app;
		return Utils.android.getApplicationContext().getSystemService(DownloadManager.class) as android.app.DownloadManager;
	}

	private file(target: KinoMediaTarget, isReady: boolean): java.io.File {
		return new java.io.File(this.folder, mediaTargetKey(target) + (isReady ? '' : '.part'));
	}

	/** Where a movie or episode is on this device, if all of it is */
	sourceOf(target: KinoMediaTarget): string | null {
		const file = this.file(target, true);
		return file.exists() ? android.net.Uri.fromFile(file).toString() : null;
	}

	list(): OfflineItem[] {
		return this.media.map(({ target, title, show, poster, size, isReady }) => {
			const item = { target, title, show, poster, size };
			if (isReady) return { ...item, state: 'ready', saved: size };
			return { ...item, state: 'waiting', saved: ByteSize.from(0), ...this.progress.get(mediaTargetKey(target)) };
		});
	}

	onChange(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	private save(): void {
		writeJSON(this.listPath, this.media);
	}

	private stopTimer(): void {
		clearInterval(this.timer);
		this.timer = undefined;
	}

	/** Reads what the download manager did, and keeps doing so while there is something left. */
	private update(): void {
		const downloads = this.readDownloads();

		for (const media of this.media) {
			const key = mediaTargetKey(media.target);
			if (media.isReady) {
				if (!this.file(media.target, true).exists()) Object.assign(media, { isReady: false, download: null });
				else continue;
			}

			const progress = media.download === null ? undefined : downloads.get(media.download);
			this.progress.set(key, progress ?? { state: 'failed', saved: ByteSize.from(0) });
			if (progress?.size) media.size = progress.size;
			if (progress?.state != 'ready') continue;

			const file = this.file(media.target, true);
			if (!this.file(media.target, false).renameTo(file)) {
				this.progress.set(key, { state: 'failed', saved: ByteSize.from(0) });
				continue;
			}
			this.manager.remove(longArray(media.download!) as any);
			Object.assign(media, { isReady: true, download: null, size: ByteSize.from(file.length()) });
		}

		this.save();
		for (const listener of this.listeners) listener();

		const isActive = this.list().some(({ state }) => state == 'waiting' || state == 'downloading');
		if (!isActive) this.stopTimer();
		else this.timer ??= setInterval(() => this.update(), updateInterval.total('milliseconds'));
	}

	/** The state of this app's downloads, by ID */
	private readDownloads(): Map<number, Progress> {
		const { DownloadManager } = android.app;
		const cursor = this.manager.query(new DownloadManager.Query());
		const downloads = new Map<number, Progress>();
		if (!cursor) return downloads;

		const read = (column: string) => cursor.getLong(cursor.getColumnIndexOrThrow(column));
		try {
			while (cursor.moveToNext()) {
				const saved = read(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR);
				const total = read(DownloadManager.COLUMN_TOTAL_SIZE_BYTES);
				downloads.set(read(DownloadManager.COLUMN_ID), {
					...this.stateOf(read(DownloadManager.COLUMN_STATUS), read(DownloadManager.COLUMN_REASON)),
					saved: ByteSize.from(saved),
					size: total > 0 ? ByteSize.from(total) : undefined,
				});
			}
		} finally {
			cursor.close();
		}
		return downloads;
	}

	private stateOf(status: number, reason: number): Pick<Progress, 'state' | 'detail'> {
		const { DownloadManager } = android.app;
		switch (status) {
			case DownloadManager.STATUS_SUCCESSFUL:
				return { state: 'ready' };
			case DownloadManager.STATUS_RUNNING:
				return { state: 'downloading' };
			case DownloadManager.STATUS_FAILED:
				return {
					state: 'failed',
					detail: reason == DownloadManager.ERROR_INSUFFICIENT_SPACE ? text('kino.offline.no_space') : undefined,
				};
			case DownloadManager.STATUS_PAUSED:
				if (reason == DownloadManager.PAUSED_QUEUED_FOR_WIFI)
					return { state: 'waiting', detail: text('kino.offline.waiting_wifi') };
				return { state: 'waiting', detail: text('kino.offline.waiting_connection') };
			default:
				return { state: 'waiting' };
		}
	}

	private start(media: OfflineMedia): number {
		const { DownloadManager } = android.app;
		this.file(media.target, false).delete();

		const request = new DownloadManager.Request(android.net.Uri.parse(targetDataURL(media.target)))
			.setTitle(media.show ? `${media.show}: ${media.title}` : media.title)
			.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE)
			.setAllowedOverMetered(!isWifiOnly())
			.setDestinationUri(android.net.Uri.fromFile(this.file(media.target, false)));
		if (token) request.addRequestHeader('Authorization', 'Bearer ' + token);
		return this.manager.enqueue(request);
	}

	private discard(targets: KinoMediaTarget[]): void {
		const keys = new Set(targets.map(mediaTargetKey));
		const isDiscarded = ({ target }: KeptMedia) => keys.has(mediaTargetKey(target));

		for (const { target, download } of this.media.filter(isDiscarded)) {
			if (download !== null) this.manager.remove(longArray(download) as any);
			this.file(target, false).delete();
			this.file(target, true).delete();
			this.progress.delete(mediaTargetKey(target));
		}
		this.media = this.media.filter(media => !isDiscarded(media));
	}

	add(added: OfflineMedia[]): Promise<void> {
		this.discard(added.map(({ target }) => target));
		for (const media of added) this.media.push({ ...media, download: this.start(media), isReady: false });
		this.update();
		return Promise.resolve();
	}

	remove(targets: KinoMediaTarget[]): Promise<void> {
		this.discard(targets);
		this.update();
		return Promise.resolve();
	}

	free(): Promise<ByteSize> {
		return Promise.resolve(ByteSize.from(this.folder.getUsableSpace()));
	}

	saveImage = saveImage;

	/** Changes which connections are used, starting downloads that haven't finished again. */
	setWifiOnly(isOnly: boolean): void {
		if (isOnly == isWifiOnly()) return;
		ApplicationSettings.setBoolean(wifiKey, isOnly);
		for (const media of this.media) {
			if (media.isReady || this.progress.get(mediaTargetKey(media.target))?.state == 'failed') continue;
			if (media.download !== null) this.manager.remove(longArray(media.download) as any);
			media.download = this.start(media);
		}
		this.update();
	}
}

export let deviceFiles: DeviceFiles;

/** Opens the media an account keeps on this device. */
export function openDeviceFiles(account: AccountInfo): DeviceFiles {
	return (deviceFiles ??= new DeviceFiles(account));
}
