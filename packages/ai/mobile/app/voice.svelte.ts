import { Transcription } from '@axium/ai/common';
import { speechDetector, Voice, voiceState, type Clip, type Recording, type RecordOptions } from '@axium/ai/client/voice';
import { fetchAPI, prefix, token } from '@axium/client/requests';
import { requestPermissions } from '@axium/mobile/permissions';
import { text } from '@james-pre/locales';
import { File, Http, knownFolders, path, Utils } from '@nativescript/core';

async function request(endpoint: string, contentType: string, content: string | ArrayBuffer) {
	const response = await Http.request({
		url: prefix + endpoint,
		method: 'POST',
		headers: { 'Content-Type': contentType, Accept: '*/*', ...(token && { Authorization: 'Bearer ' + token }) },
		content,
	});
	if (response.statusCode < 400) return response.content!;

	let message = String(response.statusCode);
	try {
		message = response.content!.toJSON().message;
	} catch {
		// the status is all there is
	}
	throw new Error(message);
}

async function record(options: RecordOptions = {}): Promise<Recording<ArrayBuffer>> {
	const activity = Utils.android.getCurrentActivity();
	const isAllowed = activity && (await requestPermissions(activity, android.Manifest.permission.RECORD_AUDIO));
	if (!isAllowed) throw new Error(text('ai.mobile.microphone_denied'));

	const stopped = Promise.withResolvers<ArrayBuffer>();
	const isListening = speechDetector(options);
	let isDetecting = !!(options.onpause || options.onsilence || options.onlevel);

	const recorder = new app.axium.audio.Recorder(
		new app.axium.audio.Recorder.Listener({
			onLevel: level => isDetecting && (isDetecting = isListening(level)),
			onStopped: wav => stopped.resolve(ArrayBuffer.from(wav)),
		})
	);

	return {
		async stop() {
			isDetecting = false;
			recorder.stop();
			return await stopped.promise;
		},
		cancel() {
			isDetecting = false;
			recorder.cancel();
		},
	};
}

async function transcribe(audio: ArrayBuffer): Promise<string> {
	const response = await request('ai/transcription', 'audio/wav', audio);
	return Transcription.parse(response.toJSON()).text;
}

/** The pause before each part */
const partPause = Temporal.Duration.from({ milliseconds: 250 });

/** Settles once the last clip has played */
let playing: Promise<void> = Promise.resolve();

let clipCount = 0;

async function synthesize(speech: string): Promise<Clip> {
	const response = await request('ai/speech', 'application/json', JSON.stringify({ text: speech }));
	const filePath = path.join(knownFolders.temp().path, `speech-${clipCount++}.wav`);
	response.toFile(filePath);

	const player = new android.media.MediaPlayer();
	const ended = Promise.withResolvers<void>();
	let isStopped = false;

	function finish(): void {
		if (isStopped) return;
		isStopped = true;
		player.release();
		File.fromPath(filePath).removeSync();
		ended.resolve();
	}

	player.setOnCompletionListener(new android.media.MediaPlayer.OnCompletionListener({ onCompletion: finish }));
	player.setOnErrorListener(
		new android.media.MediaPlayer.OnErrorListener({
			onError() {
				ended.reject(new Error(text('ai.mobile.playback_failed')));
				finish();
				return true;
			},
		})
	);

	async function start(): Promise<void> {
		await playing;
		if (isStopped) return;
		player.setDataSource(filePath);
		player.prepare();
		setTimeout(() => !isStopped && player.start(), partPause.total('milliseconds'));
		await ended.promise;
	}

	return {
		async play() {
			const finished = start();
			playing = finished.catch(() => {});
			await finished;
		},
		stop: finish,
	};
}

function prepare(): void {
	fetchAPI('POST', 'ai/voice/prepare', {}).catch(() => {});
}

const state = $state(voiceState());

const packageManager = Utils.android.getApplicationContext().getPackageManager();

const voice = new Voice<ArrayBuffer>(state, {
	hasMicrophone: packageManager.hasSystemFeature(android.content.pm.PackageManager.FEATURE_MICROPHONE),
	record,
	transcribe,
	synthesize,
	prepare,
});

export default voice;
