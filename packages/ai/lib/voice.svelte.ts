import * as ai from '@axium/ai/common';
import { maxPartLength, SpeechBuffer } from '@axium/ai/speech';
import { logWarnings, prefix, token } from '@axium/client/requests';
import features from '@axium/core/features';

/** What voice features the instance's models allow */
export const available = $state({ dictation: false, speech: false });

/** Updates what is {@link available} from the instance's models */
export function useModels({ models, roles }: Pick<ai.Models, 'models' | 'roles'>): void {
	const enabled = features('ai-voice');
	available.dictation = enabled && !!navigator.mediaDevices && !!ai.resolveRole(models, roles, 'stt');
	available.speech = enabled && !!ai.resolveRole(models, roles, 'tts');
}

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

export interface Recording {
	/** Ends the recording and gives it as WAV */
	stop(): Promise<Blob>;
	/** Ends the recording and discards it */
	cancel(): void;
}

export interface RecordOptions {
	/** Called once the speaker pauses after talking */
	onpause?(): void;
	/** Called when nobody talks for a while after recording starts */
	onsilence?(): void;
	/** Called about 60 times a second with the input level, from 0 to 1 */
	onlevel?(level: number): void;
}

/** How long a pause ends a recording, in milliseconds */
const pauseLength = 1200;

/** How long to wait for someone to talk, in milliseconds */
const silenceLength = 8000;

/** Watches a stream's input level to tell speech from background noise */
function detectSpeech(stream: MediaStream, options: RecordOptions): () => void {
	const context = new AudioContext();
	const analyser = context.createAnalyser();
	analyser.fftSize = 1024;
	context.createMediaStreamSource(stream).connect(analyser);

	const samples = new Float32Array(analyser.fftSize);
	const started = performance.now();
	let noise = 0.01,
		spoke = false,
		lastSpeech = started,
		frame = 0;

	function check(): void {
		analyser.getFloatTimeDomainData(samples);
		const level = Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);
		const now = performance.now();
		options.onlevel?.(Math.min(1, level * 8));

		if (now - started < 300) noise = Math.max(noise, level);
		else if (level > Math.max(0.02, noise * 2.5)) {
			spoke = true;
			lastSpeech = now;
		}

		if (spoke && now - lastSpeech > pauseLength) return options.onpause?.();
		if (!spoke && now - started > silenceLength) return options.onsilence?.();
		frame = requestAnimationFrame(check);
	}
	frame = requestAnimationFrame(check);

	return () => {
		cancelAnimationFrame(frame);
		void context.close();
	};
}

/**
 * Starts recording from the microphone, asking for permission when needed.
 * @throws when the microphone can't be used
 */
export async function record(options: RecordOptions = {}): Promise<Recording> {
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

export async function transcribe(audio: Blob): Promise<string> {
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

async function synthesize(text: string, signal: AbortSignal): Promise<AudioBuffer> {
	const response = await request('ai/speech', {
		method: 'POST',
		body: JSON.stringify({ text }),
		headers: { 'Content-Type': 'application/json' },
		signal,
	});
	return await useAudioContext().decodeAudioData(await response.arrayBuffer());
}

/** The pause between parts, in seconds */
const partPause = 0.25;

/** Speaks Markdown as it arrives, synthesizing each part as soon as it's ready and playing them back to back */
class Speaker {
	protected buffer = new SpeechBuffer();
	protected parts: string[] = [];
	protected ended = false;
	protected controller = new AbortController();
	protected wake?: () => void;
	protected sources = new Set<AudioBufferSourceNode>();
	/** When the scheduled audio ends, in the audio context's time */
	protected scheduledUntil = 0;
	/** Settles once everything is spoken or the speaker is stopped; rejects when speech can't be made or played */
	readonly done: Promise<void>;

	constructor(public readonly id: string) {
		this.done = this.run();
	}

	push(text: string): void {
		this.add(this.buffer.push(text));
	}

	/** Marks the text as complete, so what is left is spoken */
	end(): void {
		this.add(this.buffer.end());
		this.ended = true;
		this.wake?.();
	}

	stop(): void {
		this.controller.abort();
		for (const source of this.sources) source.stop();
		this.wake?.();
	}

	protected add(parts: string[]): void {
		if (!parts.length) return;
		this.parts.push(...parts);
		this.wake?.();
	}

	/**
	 * Waits for text to speak: the first part alone so speech starts sooner, then whatever has queued up since.
	 * @returns nothing once there is nothing left
	 */
	protected async next(first: boolean): Promise<string | undefined> {
		const { signal } = this.controller;
		while (!this.parts.length) {
			if (this.ended || signal.aborted) return;
			const { promise, resolve } = Promise.withResolvers<void>();
			this.wake = resolve;
			await promise;
		}
		if (signal.aborted) return;

		let text = this.parts.shift()!;
		while (!first && this.parts.length && text.length + this.parts[0].length < maxPartLength) {
			text += ' ' + this.parts.shift();
		}
		return text;
	}

	/** Plays audio after what is already scheduled, resolving once it has played */
	protected play(audio: AudioBuffer): Promise<void> {
		const context = useAudioContext();
		const source = context.createBufferSource();
		source.buffer = audio;
		source.connect(context.destination);

		const start = Math.max(context.currentTime, this.scheduledUntil);
		this.scheduledUntil = start + audio.duration + partPause;
		this.sources.add(source);
		source.start(start);

		const { promise, resolve } = Promise.withResolvers<void>();
		source.addEventListener(
			'ended',
			() => {
				this.sources.delete(source);
				resolve();
			},
			{ once: true }
		);
		return promise;
	}

	protected async run(): Promise<void> {
		const { signal } = this.controller;
		let playing: Promise<void> | undefined;
		try {
			for (let text = await this.next(true); text && !signal.aborted; text = await this.next(false)) {
				const audio = await synthesize(text, signal);
				if (!signal.aborted) playing = this.play(audio);
			}
			await playing;
		} catch (error) {
			if (!signal.aborted) throw error;
		}
	}
}

let speaker = $state<Speaker>();

/** The ID of what is being spoken, e.g. a message's */
export function speaking(): string | undefined {
	return speaker?.id;
}

export function stopSpeaking(): void {
	speaker?.stop();
	speaker = undefined;
}

function startSpeaking(id: string): Speaker {
	stopSpeaking();
	useAudioContext();
	const started = new Speaker(id);
	speaker = started;
	void started.done
		.catch(() => {})
		.finally(() => {
			if (speaker == started) speaker = undefined;
		});
	return started;
}

/**
 * Speaks Markdown aloud, replacing anything already being spoken.
 * @throws when the speech can't be made or played
 */
export async function speak(id: string, markdown: string): Promise<void> {
	const started = startSpeaking(id);
	started.push(markdown);
	started.end();
	await started.done;
}

export type Phase = 'idle' | 'listening' | 'transcribing' | 'responding' | 'speaking';

/** Conversation mode: talking with the assistant hands-free */
export const conversation = $state({
	active: false,
	phase: 'idle' as Phase,
	/** The microphone's level while listening, from 0 to 1 */
	level: 0,
	error: null as string | null,
});

/** Sends what the user said; set by the composer on the page */
type Sender = (text: string) => Promise<void>;

let sender: Sender | undefined;

/**
 * Sets how conversation mode sends what the user said.
 * @returns a function that unsets it
 */
export function useSender(send: Sender): () => void {
	sender = send;
	return () => {
		if (sender == send) sender = undefined;
	};
}

/** IDs of the user messages sent from this page by voice, whose replies are spoken */
const voiceTurns = new Set<string>();

/** Marks a sent user message as spoken, so its reply is read aloud in conversation mode */
export function addTurn(messageId: string): void {
	voiceTurns.add(messageId);
}

export function isTurn(messageId: string): boolean {
	return voiceTurns.has(messageId);
}

let recording: Recording | undefined;

/** Text of the current turn's replies that the speaker already has */
let followed = { turn: '', length: 0, ended: false };

function fail(error: unknown): void {
	conversation.error = error instanceof Error ? error.message : String(error);
	conversation.phase = 'idle';
}

async function finishListening(): Promise<void> {
	if (!recording || conversation.phase != 'listening') return;
	const current = recording;
	recording = undefined;
	conversation.level = 0;
	conversation.phase = 'transcribing';

	try {
		const text = await transcribe(await current.stop());
		if (!conversation.active) return;
		if (!text) {
			conversation.phase = 'idle';
			return;
		}
		if (!sender) throw new Error('Nothing can send messages on this page');
		conversation.phase = 'responding';
		await sender(text);
	} catch (error) {
		fail(error);
	}
}

/** Starts listening, interrupting anything being spoken */
export async function listen(): Promise<void> {
	stopSpeaking();
	recording?.cancel();
	conversation.error = null;
	conversation.phase = 'listening';

	try {
		recording = await record({
			onpause: () => void finishListening(),
			onsilence() {
				recording?.cancel();
				recording = undefined;
				conversation.level = 0;
				conversation.phase = 'idle';
			},
			onlevel: level => (conversation.level = level),
		});
	} catch (error) {
		fail(error);
	}
}

/** What the main button does: start listening, send what was said, or interrupt the reply */
export function toggle(): void {
	if (conversation.phase == 'listening') void finishListening();
	else if (conversation.phase != 'transcribing') void listen();
}

/** Loads the voice models ahead of use, ignoring failures */
export function prepare(): void {
	void request('ai/voice/prepare', {
		method: 'POST',
		body: '{}',
		headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
	}).catch(() => {});
}

export function startConversation(): void {
	conversation.active = true;
	useAudioContext();
	prepare();
	void listen();
}

export function endConversation(): void {
	conversation.active = false;
	conversation.phase = 'idle';
	conversation.level = 0;
	recording?.cancel();
	recording = undefined;
	stopSpeaking();
}

/**
 * Whether the messages after a user's message are a finished reply:
 * not between tool steps, but done, paused for approval, stopped or failed.
 */
export function isSettled(after: ai.Message[]): boolean {
	const last = after.at(-1);
	if (!last || after.some(message => message.status == 'pending')) return false;
	if (after.some(message => message.status == 'awaiting')) return true;
	if (last.status == 'cancelled' || last.status == 'error') return last.role == 'assistant' || last.status == 'cancelled';
	return last.role == 'assistant' && !last.toolCalls?.length;
}

/**
 * Speaks the replies to a voice turn as they stream; call it whenever they change.
 * @param turn The ID of the user message the replies answer
 * @param text The replies' text so far, joined in order
 * @param complete Whether the replies are finished
 */
export function follow(turn: string, text: string, complete: boolean): void {
	if (!conversation.active || !voiceTurns.has(turn)) return;

	if (followed.turn != turn) {
		followed = { turn, length: 0, ended: false };
		startSpeaking(turn);
	}
	if (followed.ended || speaker?.id != turn) return;

	const current = speaker;
	if (text.length > followed.length) {
		conversation.phase = 'speaking';
		current.push(text.slice(followed.length));
		followed.length = text.length;
	}
	if (!complete) return;

	followed.ended = true;
	current.end();
	void current.done.then(
		() => {
			const waiting = conversation.phase == 'speaking' || conversation.phase == 'responding';
			if (conversation.active && waiting) void listen();
		},
		error => fail(error)
	);
}
