import type { MediaState } from '@axium/client/reactive';
import { isResumable, ProgressReporter } from '@axium/kino/client';
import type { KinoViewTarget } from '@axium/kino/common';

export interface WatchTrackerOptions {
	/** Identifies the movie or episode, without the progress fields */
	target: KinoViewTarget;
	media: MediaState;
	/** Position to seek to once the media is ready, in seconds */
	resumeFrom?: number | null;
	/** How often to report while playing */
	interval?: Temporal.DurationLike;
}

/**
 * Resume playback where the viewer left off and report progress as they watch.
 *
 * Registers effects, so it has to be called while a component is initializing.
 */
export function trackWatch({ target, media, resumeFrom, interval = { seconds: 15 } }: WatchTrackerOptions): void {
	const reporter = new ProgressReporter(target);

	const send = () => void reporter.report(media.currentTime || 0, media.duration);
	const sendClosing = () => reporter.reportClosing(media.currentTime || 0, media.duration);

	let started = false;

	$effect(() => {
		if (started || !media.element || !media.duration) return;
		started = true;
		if (resumeFrom && isResumable({ position: resumeFrom, duration: media.duration })) media.currentTime = resumeFrom;
	});

	$effect(() => {
		send();

		const timer = setInterval(() => {
			if (!media.paused) send();
		}, Temporal.Duration.from(interval).total('milliseconds'));

		function onHide() {
			if (document.visibilityState == 'hidden') sendClosing();
		}

		document.addEventListener('visibilitychange', onHide);
		addEventListener('pagehide', sendClosing);

		return () => {
			clearInterval(timer);
			document.removeEventListener('visibilitychange', onHide);
			removeEventListener('pagehide', sendClosing);
			send();
		};
	});
}
