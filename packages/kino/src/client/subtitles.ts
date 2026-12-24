import { fetchAPI, getSaved, NetworkError, token } from '@axium/client/requests';
import { text } from '@james-pre/locales';
import { subtitlesURL } from './api.js';
import type { KinoAudioTrack, KinoMediaTarget, KinoPreferences, KinoSubtitles, KinoSubtitlesInit } from '../common.js';

export async function getSubtitles(target: KinoMediaTarget): Promise<KinoSubtitles[]> {
	return await fetchAPI('GET', 'kino/subtitles', target);
}

export async function getAudioTracks(target: KinoMediaTarget): Promise<KinoAudioTrack[]> {
	return await fetchAPI('GET', 'kino/audio', target);
}

export async function addSubtitles(init: KinoSubtitlesInit): Promise<KinoSubtitles> {
	return await fetchAPI('PUT', 'kino/subtitles', init);
}

export async function deleteSubtitles(id: string): Promise<void> {
	await fetchAPI('DELETE', 'kino/subtitles/:id', undefined, id);
}

/** Reads a subtitle file, which is often in an older encoding than UTF-8 when it isn't in English. */
export function decodeSubtitles(content: Uint8Array<ArrayBuffer>): string {
	try {
		return new TextDecoder('utf-8', { fatal: true }).decode(content);
	} catch {
		return new TextDecoder('windows-1252').decode(content);
	}
}

/** Names for each of a title's subtitles, numbering those that would be the same. */
export function subtitlesLabels(subtitles: KinoSubtitles[], locale: string): Map<KinoSubtitles, string> {
	const names = new Intl.DisplayNames(locale, { type: 'language' });

	const labels = subtitles.map(({ language, title, forced, hearing_impaired }) => {
		const name = (language && names.of(language)) || title || text('kino.subtitles.unknown');
		if (forced) return text('kino.subtitles.forced', { name });
		if (hearing_impaired) return text('kino.subtitles.hearing_impaired', { name });
		return name;
	});

	return new Map(
		subtitles.map((track, index) => {
			const same = labels.slice(0, index + 1).filter(label => label == labels[index]).length;
			return [track, same > 1 ? `${labels[index]} ${same}` : labels[index]];
		})
	);
}

/** The subtitles to start with, going by what the user last chose. Without a choice only translations of foreign parts are shown. */
export function preferredSubtitles(
	subtitles: KinoSubtitles[],
	preferences: KinoPreferences,
	audioLanguage?: string | null
): KinoSubtitles | null {
	const available = subtitles.filter(track => track.available);

	if (!preferences.subtitles)
		return (
			available.find(track => track.forced && track.language && track.language.split('-')[0] == audioLanguage?.split('-')[0]) ?? null
		);

	const full = available.filter(track => !track.forced);
	const [base] = preferences.subtitles.split('-');
	const exact = full.filter(track => track.language == preferences.subtitles);
	const matching = exact.length ? exact : full.filter(track => track.language?.split('-')[0] == base);
	return matching.find(track => track.hearing_impaired == preferences.hearing_impaired) ?? matching[0] ?? null;
}

export interface Cue {
	/** In seconds */
	start: number;
	/** In seconds */
	end: number;
	text: string;
	italic: boolean;
	/** Whether it is shown at the top, such as when there is text at the bottom of the picture */
	top: boolean;
}

/** @returns seconds from a WebVTT timestamp such as `01:02:03.500` */
function parseTime(timestamp: string): number {
	return timestamp.split(':').reduce((total, part) => total * 60 + Number(part), 0);
}

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', nbsp: '\u00a0', lrm: '\u200e', rlm: '\u200f' };

/** Reads a WebVTT file for players that draw the lines themselves. */
export function parseCues(content: string): Cue[] {
	return content.split(/\r?\n\r?\n/).flatMap(block => {
		const lines = block.trim().split(/\r?\n/);
		const timing = lines.findIndex(line => line.includes('-->'));
		if (timing == -1) return [];

		const [start, , end, ...settings] = lines[timing].trim().split(/\s+/);
		const body = lines.slice(timing + 1).join('\n');
		const line = settings.find(setting => setting.startsWith('line:'))?.slice('line:'.length);

		return {
			start: parseTime(start),
			end: parseTime(end),
			text: body.replaceAll(/<[^>]*>/g, '').replaceAll(/&(\w+);/g, (entity, name: string) => entities[name] ?? entity),
			italic: body.includes('<i>') && !/\p{L}/u.test(body.replaceAll(/<i>[^]*?<\/i>|<[^>]*>/g, '')),
			top: line !== undefined && parseFloat(line) >= 0 && parseFloat(line) < 50,
		};
	});
}

/** Loads subtitles for players that draw the lines themselves. */
export async function getCues(id: string): Promise<Cue[]> {
	const content = await getSaved('subtitles ' + id, async () => {
		const response = await fetch(subtitlesURL(id), { headers: token ? { Authorization: 'Bearer ' + token } : {} }).catch(cause => {
			throw new NetworkError(text('kino.subtitles.load_failed'), { cause });
		});
		if (!response.ok) throw new Error(text('kino.subtitles.load_failed'));
		return await response.text();
	});
	return parseCues(content as string);
}

/** The lines to show at a position, in seconds */
export function cuesAt(cues: Cue[], position: number): Cue[] {
	return cues.filter(({ start, end }) => start <= position && position < end);
}

const languages = [
	...['ar', 'bg', 'bn', 'ca', 'cs', 'da', 'de', 'el', 'en', 'es', 'et', 'eu', 'fa', 'fi', 'fil', 'fr', 'gl', 'he', 'hi', 'hr', 'hu'],
	...['id', 'is', 'it', 'ja', 'kn', 'ko', 'lt', 'lv', 'mk', 'ml', 'mr', 'ms', 'nb', 'nl', 'nn', 'pl', 'pt', 'pt-BR', 'ro', 'ru', 'sk'],
	...['sl', 'sq', 'sr', 'sv', 'sw', 'ta', 'te', 'th', 'tr', 'uk', 'ur', 'vi', 'zh', 'zh-Hans', 'zh-Hant'],
];

/** The languages that can be picked for added subtitles, sorted by name */
export function subtitlesLanguages(locale: string): { tag: string; name: string }[] {
	const names = new Intl.DisplayNames(locale, { type: 'language' });
	return languages.map(tag => ({ tag, name: names.of(tag) ?? tag })).sort((a, b) => a.name.localeCompare(b.name, locale));
}

/** @returns the language in a file name such as `Movie.en.srt` or `Movie.eng.srt` */
export function guessLanguage(name: string): string | undefined {
	const [, tag] = name.match(/[._\s-]([a-z]{2,3}(?:-[a-z]{2,4})?)\.\w+$/i) ?? [];
	if (!tag) return;
	const [language] = Intl.getCanonicalLocales(tag);
	return languages.includes(language) ? language : undefined;
}

export function audioLabels(tracks: KinoAudioTrack[], locale: string): string[] {
	const names = new Intl.DisplayNames(locale, { type: 'language' });
	return tracks.map(({ language, title }, index) => {
		const name = language && names.of(language);
		if (name && title && title.toLowerCase() != name.toLowerCase()) return `${name}, ${title}`;
		return name || title || text('kino.audio.unknown', { number: index + 1 });
	});
}
