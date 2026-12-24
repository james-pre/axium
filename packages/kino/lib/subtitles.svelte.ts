import * as preferences from '@axium/client/preferences';
import { NetworkError } from '@axium/client/requests';
import { addSubtitles, deleteSubtitles, getAudioTracks, getSubtitles, preferredSubtitles, subtitlesLabels } from '@axium/kino/client';
import type { KinoAudioTrack, KinoMediaTarget, KinoSubtitles, KinoSubtitlesInit } from '@axium/kino/common';
import { KinoPreferences } from '@axium/kino/common';
import * as locales from '@james-pre/locales';

/** The subtitles of a movie or episode, and which are shown. The choice is remembered for other titles and devices. */
export class SubtitlesState {
	list = $state.raw<KinoSubtitles[]>([]);
	/** The sound tracks of the file, which start with the one that plays by default */
	audio = $state.raw<KinoAudioTrack[]>([]);
	selected = $state.raw<KinoSubtitles | null>(null);

	readonly labels = $derived(subtitlesLabels(this.list, locales.current));

	constructor(
		readonly target: KinoMediaTarget,
		readonly userId: string
	) {}

	async load(): Promise<void> {
		const [list, audio, preferred] = await Promise.all([
			getSubtitles(this.target),
			getAudioTracks(this.target),
			preferences.get(this.userId, 'kino').catch(error => {
				if (error instanceof NetworkError) return KinoPreferences.parse({});
				throw error;
			}),
		]);
		this.list = list;
		this.audio = audio;
		this.selected = preferredSubtitles(list, preferred, audio[0]?.language);
	}

	async choose(subtitles: KinoSubtitles | null): Promise<void> {
		this.selected = subtitles;
		if (subtitles && (!subtitles.language || subtitles.forced)) return;
		const chosen = { subtitles: subtitles?.language ?? null, hearing_impaired: !!subtitles?.hearing_impaired };
		await preferences.set(this.userId, 'kino', chosen).catch(error => {
			if (!(error instanceof NetworkError)) throw error;
		});
	}

	async add(init: Omit<KinoSubtitlesInit, 'target'>): Promise<void> {
		const added = await addSubtitles({ ...init, target: this.target });
		this.list = [...this.list, added];
		await this.choose(added);
	}

	async remove(subtitles: KinoSubtitles): Promise<void> {
		await deleteSubtitles(subtitles.id);
		this.list = this.list.filter(({ id }) => id != subtitles.id);
		if (this.selected?.id == subtitles.id) this.selected = null;
	}
}
