import { Timers } from '@axium/ai/client/timers';
import type * as ai from '@axium/ai/common';
import { SvelteMap } from 'svelte/reactivity';

/** Running timers, by ID */
export const running = new SvelteMap<string, ai.Timer>();

/** Timers that ended while the page was open and haven't been dismissed, by ID */
export const finished = new SvelteMap<string, ai.Timer>();

const timers = new Timers({ running, finished, onfinish: ring, ondismiss: stopRinging });

export default timers;

/** How long the alarm sounds before stopping on its own, in milliseconds */
const ringDuration = 30_000;

let audio: AudioContext | undefined;
let ringing: ReturnType<typeof setInterval> | undefined;

function beep(): void {
	audio ??= new AudioContext();
	void audio.resume();

	for (let i = 0; i < 3; i++) {
		const start = audio.currentTime + i * 0.25;
		const oscillator = audio.createOscillator();
		const gain = audio.createGain();
		oscillator.frequency.value = 880;
		gain.gain.setValueAtTime(0.15, start);
		gain.gain.exponentialRampToValueAtTime(0.001, start + 0.15);
		oscillator.connect(gain).connect(audio.destination);
		oscillator.start(start);
		oscillator.stop(start + 0.15);
	}
}

function ring(): void {
	if (ringing) return;

	const started = Date.now();
	beep();
	ringing = setInterval(() => {
		if (Date.now() - started > ringDuration) stopRinging();
		else beep();
	}, 2000);
}

function stopRinging(): void {
	clearInterval(ringing);
	ringing = undefined;
}
