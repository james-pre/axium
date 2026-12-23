import type { Message } from '@axium/ai/common';
import arrowRotateRight from '@axium/mobile/icons/arrow-rotate-right';
import copy from '@axium/mobile/icons/copy';
import cursor from '@axium/mobile/icons/i-cursor';
import pen from '@axium/mobile/icons/pen';
import shareNodes from '@axium/mobile/icons/share-nodes';
import stop from '@axium/mobile/icons/stop';
import volume from '@axium/mobile/icons/volume-high';
import { copyText, shareText, showMenu } from '@axium/mobile/ui';
import { text } from '@james-pre/locales';
import voice from './voice.svelte';

export interface MessageActions {
	/** Shows the text so parts of it can be copied */
	onselect(message: Message): void;
	onedit?(message: Message): void;
	onretry?(): void;
}

export function toggleSpeech(message: Message): Promise<void> | void {
	if (voice.state.speaking == message.id) voice.stopSpeaking();
	else return voice.speak(message.id, message.content);
}

/** What can be done with a message, in a sheet at the bottom of the screen */
export async function messageMenu(message: Message, { onselect, onedit, onretry }: MessageActions): Promise<void> {
	const { content } = message;
	const isSpeaking = voice.state.speaking == message.id;
	const canSpeak = !!content && message.role == 'assistant' && voice.state.available.speech;
	if (!content && !onedit && !onretry) return;

	await showMenu(
		!!content && { icon: copy, text: text('mobile.forms.copy'), action: () => copyText(content) },
		!!content && { icon: cursor, text: text('ai.mobile.select_text'), action: () => onselect(message) },
		!!content && { icon: shareNodes, text: text('ai.mobile.share'), action: () => shareText(content, text('app_name.ai')) },
		canSpeak && {
			icon: isSpeaking ? stop : volume,
			text: text(isSpeaking ? 'ai.voice.stop_speaking' : 'ai.voice.speak'),
			action: () => toggleSpeech(message),
		},
		onedit && { icon: pen, text: text('ai.edit'), action: () => onedit(message) },
		onretry && { icon: arrowRotateRight, text: text('ai.retry'), action: onretry }
	);
}
