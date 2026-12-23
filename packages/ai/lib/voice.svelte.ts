import * as ai from '@axium/ai/common';
import { speechDetector, Voice, voiceState, type Clip, type Recording, type RecordOptions } from '@axium/ai/client/voice';
import { logWarnings, prefix, token } from '@axium/client/requests';

async function request(path: string, init: RequestInit): Promise<Response> {
	const headers = new Headers(init.headers);
	if (token) headers.set('Authorization', 'Bearer ' + token);

	const response = await fetch(prefix + path, { ...init, headers });
	logWarnings(response);
	if (response.ok) return response;

	const body = await response.json().catch(() => null);
	throw new Error(body?.message ?? response.statusText);
}

/** Samples per second of recordings sent for transcription */
const recordingRate = 16_000;

/** Mono 16-bit PCM in a WAV container */
function encodeWAV(samples: Float32Array, rate: number): Blob {
	const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
	const writeText = (offset: number, text: string) => {
		for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
	};

	writeText(0, 'RIFF');
	view.setUint32(4, 36 + samples.length * 2, true);
	writeText(8, 'WAVEfmt ');
	view.setUint32(16, 16, true);
	view.setUint16(20, 1, true);
	view.setUint16(22, 1, true);
	view.setUint32(24, rate, true);
	view.setUint32(28, rate * 2, true);
	view.setUint16(32, 2, true);
	view.setUint16(34, 16, true);
	writeText(36, 'data');
	view.setUint32(40, samples.length * 2, true);

	for (const [index, sample] of samples.entries()) {
		const clamped = Math.max(-1, Math.min(1, sample));
		view.setInt16(44 + index * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
	}

	return new Blob([view], { type: 'audio/wav' });
}

/** Converts a recording in any format the browser can decode */
async function toWAV(recording: Blob): Promise<Blob> {
	const context = new AudioContext();
	try {
		const decoded = await context.decodeAudioData(await recording.arrayBuffer());
		const offline = new OfflineAudioContext(1, Math.ceil(decoded.duration * recordingRate), recordingRate);
		const source = offline.createBufferSource();
		source.buffer = decoded;
		source.connect(offline.destination);
		source.start();
		return encodeWAV((await offline.startRendering()).getChannelData(0), recordingRate);
	} finally {
		void context.close();
	}
}

/** Watches a stream's input level to tell speech from background noise */
function detectSpeech(stream: MediaStream, options: RecordOptions): () => void {
	const context = new AudioContext();
	const analyser = context.createAnalyser();
	analyser.fftSize = 1024;
	context.createMediaStreamSource(stream).connect(analyser);

	const samples = new Float32Array(analyser.fftSize);
	const isListening = speechDetector(options);
	let frame = 0;

	function check(): void {
		analyser.getFloatTimeDomainData(samples);
		const level = Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);
		if (isListening(level)) frame = requestAnimationFrame(check);
	}
	frame = requestAnimationFrame(check);

	return () => {
		cancelAnimationFrame(frame);
		void context.close();
	};
}

async function record(options: RecordOptions = {}): Promise<Recording> {
	const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
	const recorder = new MediaRecorder(stream);
	const chunks: Blob[] = [];
	recorder.addEventListener('dataavailable', event => chunks.push(event.data));
	recorder.start();

	const stopDetecting = options.onpause || options.onsilence || options.onlevel ? detectSpeech(stream, options) : undefined;

	function end(): Promise<void> {
		stopDetecting?.();
		const { promise, resolve } = Promise.withResolvers<void>();
		recorder.addEventListener('stop', () => resolve(), { once: true });
		if (recorder.state != 'inactive') recorder.stop();
		else resolve();
		for (const track of stream.getTracks()) track.stop();
		return promise;
	}

	return {
		async stop() {
			await end();
			return await toWAV(new Blob(chunks, { type: recorder.mimeType }));
		},
		cancel: () => void end(),
	};
}

async function transcribe(audio: Blob): Promise<string> {
	const response = await request('ai/transcription', {
		method: 'POST',
		body: audio,
		headers: { 'Content-Type': audio.type, Accept: 'application/json' },
	});
	const { text } = ai.Transcription.parse(await response.json());
	return text;
}

let audioContext: AudioContext | undefined;

/** The audio context speech plays in, kept open so clips play back to back. Browsers only let it start during a user gesture. */
function useAudioContext(): AudioContext {
	audioContext ??= new AudioContext();
	if (audioContext.state == 'suspended') void audioContext.resume();
	return audioContext;
}

/** The pause between parts */
const partPause = Temporal.Duration.from({ milliseconds: 250 });

/** When the scheduled audio ends, in the audio context's time */
let scheduledUntil = 0;

async function synthesize(text: string, signal: AbortSignal): Promise<Clip> {
	const response = await request('ai/speech', {
		method: 'POST',
		body: JSON.stringify({ text }),
		headers: { 'Content-Type': 'application/json' },
		signal,
	});
	const audio = await useAudioContext().decodeAudioData(await response.arrayBuffer());

	const context = useAudioContext();
	const source = context.createBufferSource();
	source.buffer = audio;
	source.connect(context.destination);

	return {
		async play() {
			const start = Math.max(context.currentTime, scheduledUntil);
			scheduledUntil = start + audio.duration + partPause.total('seconds');
			const { promise, resolve } = Promise.withResolvers<void>();
			source.addEventListener('ended', () => resolve(), { once: true });
			source.start(start);
			await promise;
		},
		stop() {
			source.stop();
			scheduledUntil = 0;
		},
	};
}

function prepare(): void {
	void request('ai/voice/prepare', {
		method: 'POST',
		body: '{}',
		headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
	}).catch(() => {});
}

const state = $state(voiceState());

const voice = new Voice(state, {
	hasMicrophone: !!navigator.mediaDevices,
	record,
	transcribe,
	synthesize,
	prepare,
	unlock: useAudioContext,
});

export default voice;
