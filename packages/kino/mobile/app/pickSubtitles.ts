import { decodeSubtitles } from '@axium/kino/client';
import type { KinoSubtitlesInit } from '@axium/kino/common';
import { pickFiles } from '@axium/mobile/files';
import { text } from '@james-pre/locales';
import { showModal } from '@nativescript-community/svelte-native';
import AddSubtitles from './AddSubtitles.svelte';

export type SubtitlesDetails = Pick<KinoSubtitlesInit, 'language' | 'hearing_impaired'>;

/** Lets the user pick a subtitle file and say what it is, resolving with nothing if they back out. */
export async function pickSubtitles(): Promise<Omit<KinoSubtitlesInit, 'target'> | undefined> {
	const [file] = await pickFiles({ multiple: false });
	if (!file) return;
	if (!/\.(srt|vtt)$/i.test(file.name)) throw new Error(text('kino.subtitles.wrong_type'));

	const details = await showModal<SubtitlesDetails | undefined, object>({
		page: AddSubtitles,
		props: { name: file.name },
		fullscreen: false,
	});
	if (!details) return;

	const chunks = await Array.fromAsync(file.stream());
	const content = new Uint8Array(chunks.reduce((size, chunk) => size + chunk.length, 0));
	let offset = 0;
	for (const chunk of chunks) {
		content.set(chunk, offset);
		offset += chunk.length;
	}
	return { ...details, content: decodeSubtitles(content) };
}
