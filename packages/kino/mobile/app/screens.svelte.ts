import type { Media } from '@axium/kino/client';
import type { KinoDownloadTarget, KinoViewTarget } from '@axium/kino/common';
import { finishIntent, onIntent } from '@axium/mobile/intents';
import { takeShared } from '@axium/mobile/sharing';
import { shared } from './uploads.svelte';

export type Screen =
	| { kind: 'search' }
	| { kind: 'offline' }
	| { kind: 'movie'; id: number }
	| { kind: 'show'; id: number }
	| { kind: 'season'; id: number; season: number }
	| { kind: 'episode'; id: number; season: number; episode: number };

/** What covers the tabs, topmost last */
export const screens = $state<Screen[]>([]);

/** What a widget asked to play */
export const requested = $state<{ watch: KinoViewTarget | null }>({ watch: null });

export function openMedia({ type, id }: Pick<Media, 'type' | 'id'>): void {
	screens.push({ kind: type == 'movie' ? 'movie' : 'show', id });
}

export function openTarget(target: KinoDownloadTarget): void {
	const { type: kind, ...rest } = target;
	screens.push({ kind, ...rest } as Screen);
}

/** Goes back to a screen, or opens it when it isn't behind the current one. */
export function returnTo(screen: Screen): void {
	const key = JSON.stringify(screen);
	const index = screens.findIndex(other => JSON.stringify(other) == key);
	if (index < 0) screens.push(screen);
	else screens.splice(index + 1);
}

export function closeScreen(): void {
	screens.pop();
}

onIntent(intent => {
	const files = takeShared(intent)?.files;
	if (files?.length) {
		shared.files = files;
		screens.splice(0, screens.length, { kind: 'search' });
		return;
	}

	const { page, numbers, action } =
		/^\/(?<page>movies|tv)\/(?<numbers>[\d/]+?)(?<action>\/watch)?\/?$/.exec(intent.getData()?.getPath() ?? '')?.groups ?? {};
	if (!page) return;
	const [id, season, episode] = numbers.split('/').map(Number);

	screens.splice(0);
	if (action) requested.watch = page == 'movies' ? { type: 'movie', id } : { type: 'tv', id, season, episode };
	else if (page == 'movies') screens.push({ kind: 'movie', id });
	else if (episode) screens.push({ kind: 'episode', id, season, episode });
	else if (season !== undefined) screens.push({ kind: 'season', id, season });
	else screens.push({ kind: 'show', id });
	finishIntent(intent);
});
