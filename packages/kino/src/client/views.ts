import * as io from 'ioium';
import type { KinoEpisode, KinoProgress, KinoSeason, KinoView, KinoViewInit, KinoViewTarget } from '../common.js';
import { getSeason, recordViewClosing } from './api.js';
import { isQueueing, recordView } from './progress.js';

/** How close to the end something counts as finished, in seconds */
const finishedMargin = 10;

/** Whether someone stopped partway through, rather than at the start or near the end */
export function isResumable(progress?: Partial<KinoProgress> | null): boolean {
	return !!progress?.position && (!progress.duration || progress.position < progress.duration - finishedMargin);
}

/** The episode to offer for watching: the last one viewed, or else the first of `season` or of the show */
export async function episodeToWatch(
	id: number,
	view?: (KinoView & { type: 'tv' }) | null,
	season?: KinoSeason
): Promise<KinoEpisode | undefined> {
	if (view) return view.episode;
	const { episodes } = season ?? (await getSeason(id, 1));
	return episodes?.find(episode => episode.episode_number === 1 && episode.upload);
}

/** Reports how far through a movie or episode the viewer is. */
export class ProgressReporter {
	private lastPosition = -1;

	constructor(public readonly target: KinoViewTarget) {}

	/** What to report, or `null` when the player is still at the last reported moment. Both are in seconds. */
	private next(position: number, duration: number): KinoViewInit | null {
		if (Math.abs(position - this.lastPosition) < 1) return null;
		this.lastPosition = position;

		// The duration is NaN until metadata loads, and Infinity for streams of unknown length
		return { ...this.target, position, duration: Number.isFinite(duration) && duration > 0 ? duration : undefined };
	}

	/** Failures are only logged, since they should never interrupt playback. */
	async report(position: number, duration: number): Promise<void> {
		const init = this.next(position, duration);
		if (!init) return;
		await recordView(init).catch(e => io.debug('Kino: could not record progress: ' + io.errorText(e)));
	}

	/** Reports while the page is going away. */
	reportClosing(position: number, duration: number): void {
		const init = this.next(position, duration);
		if (!init) return;
		if (isQueueing()) void recordView(init);
		else recordViewClosing(init);
	}
}
