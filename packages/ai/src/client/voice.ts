import features from '@axium/core/features';
import * as ai from '../common.js';
import { maxPartLength, SpeechBuffer } from '../speech.js';
import type { ChatState } from './chat.js';

/** @template Audio What transcribing needs */
export interface Recording<Audio = Blob> {
	/** Ends the recording and gives it in a format the server can transcribe */
	stop(): Promise<Audio>;
	/** Ends the recording and discards it */
	cancel(): void;
}

export interface RecordOptions {
	/** Called once the speaker pauses after talking */
	onpause?(): void;
	/** Called when nobody talks for a while after recording starts */
	onsilence?(): void;
	/** Called many times a second with the input level, from 0 to 1 */
	onlevel?(level: number): void;
}

/** Audio that is ready to play */
export interface Clip {
	/** Plays after what is already playing, resolving once it has finished */
	play(): Promise<void>;
	stop(): void;
}

/** Recording and playing audio, which depends on where the app runs */
export interface AudioDevice<Audio> {
	hasMicrophone: boolean;
	/**
	 * Starts recording from the microphone, asking for permission when needed.
	 * @throws when the microphone can't be used
	 */
	record(this: void, options?: RecordOptions): Promise<Recording<Audio>>;
	transcribe(this: void, recording: Audio): Promise<string>;
	synthesize(this: void, text: string, signal: AbortSignal): Promise<Clip>;
	/** Loads the voice models ahead of use, ignoring failures */
	prepare(this: void): void;
	/** Gets ready to play audio, in response to the user's action */
	unlock?(this: void): void;
}

/** How long a pause ends a recording */
const pauseLength = Temporal.Duration.from({ milliseconds: 1200 });

/** How long to wait for someone to talk */
const silenceLength = Temporal.Duration.from({ seconds: 8 });

/** How long background noise is measured before listening for speech */
const noiseLength = Temporal.Duration.from({ milliseconds: 300 });

/**
 * Tells speech from background noise by a recording's level.
 * @returns a function to call with the root mean square of the latest samples, which gives whether to keep listening
 */
export function speechDetector(options: RecordOptions): (level: number) => boolean {
	const started = Temporal.Now.instant();
	const noiseEnd = started.add(noiseLength),
		silenceEnd = started.add(silenceLength);
	let noise = 0.01,
		spoke = false,
		pauseEnd = started;

	return level => {
		const now = Temporal.Now.instant();
		options.onlevel?.(Math.min(1, level * 8));

		if (Temporal.Instant.compare(now, noiseEnd) < 0) noise = Math.max(noise, level);
		else if (level > Math.max(0.02, noise * 2.5)) {
			spoke = true;
			pauseEnd = now.add(pauseLength);
		}

		if (spoke && Temporal.Instant.compare(now, pauseEnd) > 0) options.onpause?.();
		else if (!spoke && Temporal.Instant.compare(now, silenceEnd) > 0) options.onsilence?.();
		else return true;
		return false;
	};
}

/** Speaks Markdown as it arrives, synthesizing each part as soon as it's ready and playing them back to back */
class Speaker {
	protected buffer = new SpeechBuffer();
	protected parts: string[] = [];
	protected ended = false;
	protected controller = new AbortController();
	protected wake?: () => void;
	protected clips = new Set<Clip>();
	/** Settles once everything is spoken or the speaker is stopped; rejects when speech can't be made or played */
	readonly done: Promise<void>;

	constructor(
		readonly id: string,
		protected readonly device: Pick<AudioDevice<never>, 'synthesize'>
	) {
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
		for (const clip of this.clips) clip.stop();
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

	protected async play(clip: Clip): Promise<void> {
		this.clips.add(clip);
		await clip.play().finally(() => this.clips.delete(clip));
	}

	protected async run(): Promise<void> {
		const { signal } = this.controller;
		let playing: Promise<void> | undefined;
		try {
			for (let text = await this.next(true); text && !signal.aborted; text = await this.next(false)) {
				const clip = await this.device.synthesize(text, signal);
				if (!signal.aborted) playing = this.play(clip);
			}
			await playing;
		} catch (error) {
			if (!signal.aborted) throw error;
		}
	}
}

export type Phase = 'idle' | 'listening' | 'transcribing' | 'responding' | 'speaking';

/** What voice is doing. It is changed in place, so user interfaces can pass reactive state. */
export interface VoiceState {
	/** What the instance's models allow */
	available: { dictation: boolean; speech: boolean };
	/** Conversation mode: talking with the assistant hands-free */
	conversation: {
		active: boolean;
		phase: Phase;
		/** The microphone's level while listening, from 0 to 1 */
		level: number;
		error: string | null;
	};
	/** The ID of what is being spoken, e.g. a message's */
	speaking: string | undefined;
}

export function voiceState(): VoiceState {
	return {
		available: { dictation: false, speech: false },
		conversation: { active: false, phase: 'idle', level: 0, error: null },
		speaking: undefined,
	};
}

/** Sends what the user said; set by the composer on the page */
export type Sender = (text: string) => Promise<void>;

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

/** Reads messages aloud and holds spoken conversations */
export class Voice<Audio = Blob> {
	protected speaker?: Speaker;
	protected sender?: Sender;
	protected recording?: Recording<Audio>;
	/** IDs of the user messages sent from this page by voice, whose replies are spoken */
	protected readonly turns = new Set<string>();
	/** Text of the current turn's replies that the speaker already has */
	protected followed = { turn: '', length: 0, ended: false };

	constructor(
		readonly state: VoiceState,
		readonly device: AudioDevice<Audio>
	) {}

	/** Updates what is available from the instance's models */
	useModels({ models, roles }: Pick<ai.Models, 'models' | 'roles'>): void {
		const enabled = features('ai-voice');
		this.state.available.dictation = enabled && this.device.hasMicrophone && !!ai.resolveRole(models, roles, 'stt');
		this.state.available.speech = enabled && !!ai.resolveRole(models, roles, 'tts');
	}

	/**
	 * Sets how conversation mode sends what the user said.
	 * @returns a function that unsets it
	 */
	useSender(send: Sender): () => void {
		this.sender = send;
		return () => {
			if (this.sender == send) this.sender = undefined;
		};
	}

	stopSpeaking(): void {
		this.speaker?.stop();
		this.speaker = undefined;
		this.state.speaking = undefined;
	}

	protected startSpeaking(id: string): Speaker {
		this.stopSpeaking();
		this.device.unlock?.();
		const started = new Speaker(id, this.device);
		this.speaker = started;
		this.state.speaking = id;
		void started.done
			.catch(() => {})
			.finally(() => {
				if (this.speaker == started) this.stopSpeaking();
			});
		return started;
	}

	/**
	 * Speaks Markdown aloud, replacing anything already being spoken.
	 * @throws when the speech can't be made or played
	 */
	async speak(id: string, markdown: string): Promise<void> {
		const started = this.startSpeaking(id);
		started.push(markdown);
		started.end();
		await started.done;
	}

	/** Marks a sent user message as spoken, so its reply is read aloud in conversation mode */
	addTurn(messageId: string): void {
		this.turns.add(messageId);
	}

	protected fail(error: unknown): void {
		this.state.conversation.error = error instanceof Error ? error.message : String(error);
		this.state.conversation.phase = 'idle';
	}

	protected async finishListening(): Promise<void> {
		const { conversation } = this.state;
		if (!this.recording || conversation.phase != 'listening') return;
		const current = this.recording;
		this.recording = undefined;
		conversation.level = 0;
		conversation.phase = 'transcribing';

		try {
			const text = await this.device.transcribe(await current.stop());
			if (!conversation.active) return;
			if (!text) {
				conversation.phase = 'idle';
				return;
			}
			if (!this.sender) throw new Error('Nothing can send messages on this page');
			conversation.phase = 'responding';
			await this.sender(text);
		} catch (error) {
			this.fail(error);
		}
	}

	protected discardRecording(): void {
		this.recording?.cancel();
		this.recording = undefined;
		this.state.conversation.level = 0;
	}

	/** Starts listening, interrupting anything being spoken */
	async listen(): Promise<void> {
		const { conversation } = this.state;
		this.stopSpeaking();
		this.discardRecording();
		conversation.error = null;
		conversation.phase = 'listening';

		try {
			const started = await this.device.record({
				onpause: () => void this.finishListening(),
				onsilence: () => {
					this.discardRecording();
					conversation.phase = 'idle';
				},
				onlevel: level => (conversation.level = level),
			});
			if (conversation.active) this.recording = started;
			else started.cancel();
		} catch (error) {
			this.fail(error);
		}
	}

	/** What the main button does: start listening, send what was said, or interrupt the reply */
	toggle(): void {
		const { phase } = this.state.conversation;
		if (phase == 'listening') void this.finishListening();
		else if (phase != 'transcribing') void this.listen();
	}

	startConversation(): void {
		this.state.conversation.active = true;
		this.device.unlock?.();
		this.device.prepare();
		void this.listen();
	}

	endConversation(): void {
		this.state.conversation.active = false;
		this.state.conversation.phase = 'idle';
		this.discardRecording();
		this.stopSpeaking();
	}

	/**
	 * Speaks the replies to the last turn as they stream, when it was sent by voice; call it whenever the messages change.
	 */
	followMessages(messages: ChatState['messages']): void {
		const index = messages.findLastIndex(message => message.role == 'user');
		const turn = messages[index];
		if (!turn?.voice || !this.turns.has(turn.id)) return;

		const after = messages.slice(index + 1);
		const replies = after.filter(message => message.role == 'assistant');
		this.follow(turn.id, replies.map(message => message.content).join('\n'), isSettled(after));
	}

	/**
	 * @param turn The ID of the user message the replies answer
	 * @param text The replies' text so far, joined in order
	 * @param complete Whether the replies are finished
	 */
	protected follow(turn: string, text: string, complete: boolean): void {
		const { state } = this;
		if (!state.conversation.active) return;

		if (this.followed.turn != turn) {
			this.followed = { turn, length: 0, ended: false };
			this.startSpeaking(turn);
		}

		const current = this.speaker;
		if (this.followed.ended || current?.id != turn) return;

		if (text.length > this.followed.length) {
			state.conversation.phase = 'speaking';
			current.push(text.slice(this.followed.length));
			this.followed.length = text.length;
		}
		if (!complete) return;

		this.followed.ended = true;
		current.end();
		void current.done.then(
			() => {
				const waiting = state.conversation.phase == 'speaking' || state.conversation.phase == 'responding';
				if (state.conversation.active && waiting) void this.listen();
			},
			error => this.fail(error)
		);
	}
}
