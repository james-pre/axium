import { offlineFiles } from '@axium/client/web';
import { targetDataURL, type OfflineBackend, type OfflineItem, type OfflineMedia } from '@axium/kino/client';
import type { KinoMediaTarget } from '@axium/kino/common';
import ByteSize from '@james-pre/byte-size';

function pathOf(target: KinoMediaTarget): string {
	return new URL(targetDataURL(target)).pathname;
}

let backend: Promise<OfflineBackend> | undefined;

async function openFiles(): Promise<OfflineBackend> {
	await offlineFiles.init();

	return {
		list() {
			let isFirst = true;
			return offlineFiles
				.list()
				.filter(({ path }) => path.startsWith('/raw/kino/'))
				.map((file): OfflineItem => {
					const item = { ...(file.data as OfflineMedia), size: ByteSize.from(file.size), saved: ByteSize.from(file.saved) };
					if (file.error) return { ...item, state: 'failed', detail: file.error };
					if (offlineFiles.isKept(file)) return { ...item, state: 'ready' };
					const state = isFirst && navigator.onLine ? 'downloading' : 'waiting';
					isFirst = false;
					return { ...item, state };
				});
		},
		onChange: listener => offlineFiles.onChange(listener),
		add: media => offlineFiles.add(...media.map(item => ({ path: pathOf(item.target), size: Number(item.size), data: item }))),
		remove: targets => offlineFiles.remove(...targets.map(pathOf)),
		async free() {
			const { quota = 0, usage = 0 } = await navigator.storage.estimate();
			return ByteSize.from(Math.max(quota - usage, 0));
		},
		saveImage: url => fetch(url),
	};
}

/** Keeps media in this browser, if it can. */
export function browserFiles(): Promise<OfflineBackend | null> {
	return offlineFiles.canKeep() ? (backend ??= openFiles()) : Promise.resolve(null);
}
