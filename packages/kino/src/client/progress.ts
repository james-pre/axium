import { fetchAPI } from '@axium/client/requests';
import { onConnect } from '@axium/client/socket';
import { defineChange, type SyncStore } from '@axium/client/sync';
import * as io from 'ioium';
import { KinoTimedView, type KinoViewInit, type KinoViewTarget } from '../common.js';

/** Identifies what was watched */
function viewKey(target: KinoViewTarget): string {
	return target.type == 'movie' ? `movie-${target.id}` : `tv-${target.id}-${target.season}-${target.episode}`;
}

const recordChange = defineChange('kino.view', {
	input: KinoTimedView,
	apply() {},
	async send(view) {
		await fetchAPI('PUT', 'kino/views', view);
		return {};
	},
	merge(previous, next) {
		if (viewKey(previous) == viewKey(next)) return next;
	},
});

let queue: SyncStore | undefined;

/** Keeps what is watched offline in `store`, which should only be used for this, until it can be sent. */
export function queueViews(store: SyncStore): void {
	if (queue == store) return;
	queue = store;
	const send = () => void store.flush().catch(error => io.debug('Kino: could not send what was watched: ' + io.errorText(error)));
	onConnect(send);
	send();
}

/** Whether a view has to be kept because the server can't be reached */
export function isQueueing(): boolean {
	return queue?.status == 'offline';
}

/** Records that something was watched, and how far through it the viewer is. */
export async function recordView(init: KinoViewInit): Promise<void> {
	const view = { ...init, viewedAt: new Date() };
	if (queue) await queue.change(recordChange, view);
	else await fetchAPI('PUT', 'kino/views', view);
}

/** The latest views the server doesn't have yet, by what was watched */
export function pendingViews(): Map<string, KinoTimedView> {
	return new Map(queue?.pendingOf(recordChange).map(({ input }) => [viewKey(input), input]));
}

/** What the server doesn't have yet about how far an episode or movie was watched */
export function pendingView(target: KinoViewTarget): KinoTimedView | undefined {
	return pendingViews().get(viewKey(target));
}
