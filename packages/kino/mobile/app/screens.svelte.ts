import type { Media } from '@axium/kino/client';
import type { KinoDownloadTarget } from '@axium/kino/common';

export type Screen =
	| { kind: 'search' }
	| { kind: 'offline' }
	| { kind: 'movie'; id: number }
	| { kind: 'show'; id: number }
	| { kind: 'season'; id: number; season: number }
	| { kind: 'episode'; id: number; season: number; episode: number };

/** What covers the tabs, topmost last */
export const screens = $state<Screen[]>([]);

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
