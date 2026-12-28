import { findOfflineMedia, isPartOf, saveDetails, type OfflineBackend, type OfflineItem, type OfflineMedia } from '@axium/kino/client';
import type { KinoOfflineTarget } from '@axium/kino/common';
import { text } from '@james-pre/locales';
import ByteSize from '@james-pre/byte-size';
import * as io from 'ioium';

/** How much of a movie, episode, season or show is on this device */
export interface OfflineStatus {
	state: OfflineItem['state'];
	/** From 0 to 1 */
	progress: number;
	ready: number;
	total: number;
	size: ByteSize;
	detail?: string;
}

/** A movie, or a show with the episodes that are kept */
export interface OfflineGroup {
	target: KinoOfflineTarget & { type: 'movie' | 'show' };
	title: string;
	poster: string | null;
	items: OfflineItem[];
}

export function offlineStatus(items: OfflineItem[]): OfflineStatus {
	const size = ByteSize.sum(items.map(item => item.size));
	const state = (['downloading', 'waiting', 'failed'] as const).find(state => items.some(item => item.state == state)) ?? 'ready';
	return {
		state,
		progress: size.bytes ? Number(ByteSize.sum(items.map(item => item.saved))) / Number(size) : 0,
		ready: items.filter(item => item.state == 'ready').length,
		total: items.length,
		size,
		detail: items.find(item => item.state == state)?.detail,
	};
}

const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 0 });

export function offlineText({ state, detail, ready, total, progress }: OfflineStatus): string {
	if (state == 'ready') return text('kino.offline.title');
	if (state == 'failed') return text('kino.offline.failed');
	if (state == 'waiting') return detail ?? text('kino.offline.waiting');
	return total > 1
		? text('kino.offline.downloading_many', { ready, total })
		: text('kino.offline.downloading', { progress: percent.format(progress) });
}

/** The movies and episodes the user keeps on this device */
class OfflineLibrary {
	items = $state.raw<OfflineItem[]>([]);
	/** How much more fits on this device */
	free = $state<ByteSize>();
	/** How much space all of it takes up on this device */
	readonly used = $derived(ByteSize.sum(this.items.map(item => item.saved)));
	/** Whether media can be kept on this device */
	supported = $state(false);

	readonly status = $derived(offlineStatus(this.items));

	readonly groups = $derived.by(() => {
		const groups = Map.groupBy(this.items, ({ target }) => (target.type == 'movie' ? `movie-${target.id}` : `show-${target.id}`));
		return Array.from(groups.values(), (items): OfflineGroup => {
			const [{ target, title, show, poster }] = items;
			const episodes = items.toSorted((first, second) => {
				if (first.target.type != 'episode' || second.target.type != 'episode') return 0;
				return first.target.season - second.target.season || first.target.episode - second.target.episode;
			});
			return {
				target: { type: target.type == 'movie' ? 'movie' : 'show', id: target.id },
				title: show ?? title,
				poster,
				items: episodes,
			};
		});
	});

	protected backend?: OfflineBackend;

	/** Starts following what is kept. */
	use(backend: OfflineBackend): void {
		if (this.backend == backend) return;
		this.backend = backend;
		this.supported = true;
		backend.onChange(() => this.update());
		this.update();
	}

	protected update(): void {
		const count = this.items.filter(item => item.state == 'ready').length;
		this.items = this.backend!.list();
		if (this.free === undefined || this.items.filter(item => item.state == 'ready').length != count) void this.measure();
	}

	protected async measure(): Promise<void> {
		this.free = await this.backend!.free();
	}

	itemsOf(target: KinoOfflineTarget): OfflineItem[] {
		return this.items.filter(item => isPartOf(item.target, target));
	}

	/** Finds the movie or episodes of `target` that aren't on this device or being downloaded. */
	async findMissing(target: KinoOfflineTarget): Promise<OfflineMedia[]> {
		const kept = this.itemsOf(target).filter(item => item.state != 'failed');
		const media = await findOfflineMedia(target);
		return media.filter(({ target }) => !kept.some(item => isPartOf(item.target, target)));
	}

	/** @throws when there isn't enough space */
	async add(media: OfflineMedia[]): Promise<void> {
		const backend = this.backend!;
		await this.measure();
		const kept = this.items.filter(item => item.state != 'failed');
		const needed = ByteSize.sum([...kept, ...media].map(({ size }) => size));
		const available = this.free!.add(ByteSize.sum(kept.map(({ saved }) => saved)));
		if (needed > available) throw new Error(text('kino.offline.no_space'));

		for (const { target } of media) await saveDetails(target, url => backend.saveImage(url));
		await backend.add(media);
	}

	async retry(items: OfflineItem[]): Promise<void> {
		await this.add(items.filter(item => item.state == 'failed'));
	}

	async remove(items: OfflineItem[]): Promise<void> {
		await this.backend!.remove(items.map(({ target }) => target));
		await this.measure().catch(error => io.debug('Kino: could not measure the free space: ' + io.errorText(error)));
	}
}

export const offline = new OfflineLibrary();
