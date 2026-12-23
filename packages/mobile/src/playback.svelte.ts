import { token } from '@axium/client/requests';
import { Application, Utils } from '@nativescript/core';
import { SystemMediaSession } from './mediaSession';

export interface PlaybackOptions {
	/** Played as it downloads, using the account's session */
	src: string;
	/** What the system shows for the video, such as on the lock screen */
	title?: string;
	subtitle?: string;
	/** Where to start, in seconds */
	start?: number;
	autoplay?: boolean;
	/** Runs when the video can't be played */
	onerror?(): void;
	/** Runs when the device can't play the video's sound */
	onsilent?(): void;
	/** Lets headphones and the lock screen skip to another video */
	onprevious?(this: void): void;
	onnext?(this: void): void;
}

/** How far a double tap, button or headphones skip */
export const skipDuration = Temporal.Duration.from({ seconds: 10 });

/** How often the position is read from the player */
const tickInterval = Temporal.Duration.from({ milliseconds: 250 });

/** Plays a video and follows its state, along with what else is playing on the device. */
export class VideoPlayback {
	ready = $state(false);
	buffering = $state(false);
	/** Whether the video is playing, or will once it has loaded */
	playing = $state(false);
	ended = $state(false);
	failed = $state(false);
	/** In seconds */
	position = $state(0);
	/** In seconds, or 0 until it is known */
	duration = $state(0);
	/** In pixels, or 0 until it is known */
	width = $state(0);
	/** In pixels, or 0 until it is known */
	height = $state(0);

	private view?: android.widget.VideoView;
	private player?: android.media.MediaPlayer;
	private session?: SystemMediaSession;
	private readonly focusRequest: android.media.AudioFocusRequest;
	private hasFocus = false;
	/** Whether to go on once another app is done playing sound */
	private resumesOnFocus = false;
	private readonly cleanup: (() => void)[] = [];

	constructor(public readonly options: PlaybackOptions) {
		this.position = options.start ?? 0;
		this.playing = !!options.autoplay;

		const { AudioAttributes, AudioFocusRequest, AudioManager } = android.media;

		this.focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
			.setAudioAttributes(
				new AudioAttributes.Builder()
					.setUsage(AudioAttributes.USAGE_MEDIA)
					.setContentType(AudioAttributes.CONTENT_TYPE_MOVIE)
					.build()
			)
			.setOnAudioFocusChangeListener(
				new AudioManager.OnAudioFocusChangeListener({ onAudioFocusChange: change => this.changeFocus(change) })
			)
			.build();

		const ticking = setInterval(() => this.tick(), tickInterval.total('milliseconds'));
		this.cleanup.push(() => clearInterval(ticking));

		// Headphones were unplugged
		this.cleanup.push(Application.android.registerBroadcastReceiver(AudioManager.ACTION_AUDIO_BECOMING_NOISY, () => this.pause()));

		// The activity keeps running while it is in a small window
		const stop = () => this.pause();
		Application.android.on('activityStopped', stop);
		this.cleanup.push(() => Application.android.off('activityStopped', stop));
	}

	private get audioManager(): android.media.AudioManager {
		return Utils.android.getApplicationContext().getSystemService(android.media.AudioManager.class) as android.media.AudioManager;
	}

	/** Creates the view that shows the video, which can only happen once. */
	createView(context: android.content.Context): android.view.View {
		const { MediaPlayer, AudioManager } = android.media;
		const view = new android.widget.VideoView(context);
		this.view = view;
		view.setAudioFocusRequest(AudioManager.AUDIOFOCUS_NONE);

		view.setOnPreparedListener(new MediaPlayer.OnPreparedListener({ onPrepared: player => this.prepared(player) }));
		view.setOnInfoListener(
			new MediaPlayer.OnInfoListener({
				onInfo: (_, what) => {
					if (what == MediaPlayer.MEDIA_INFO_BUFFERING_START) this.buffering = true;
					if (what == MediaPlayer.MEDIA_INFO_BUFFERING_END) this.buffering = false;
					if (what == MediaPlayer.MEDIA_INFO_AUDIO_NOT_PLAYING) this.options.onsilent?.();
					// The device can't decode the picture, but goes on with the sound
					if (what == MediaPlayer.MEDIA_INFO_VIDEO_NOT_PLAYING) this.fail();
					return false;
				},
			})
		);
		view.setOnCompletionListener(
			new MediaPlayer.OnCompletionListener({
				onCompletion: () => {
					this.position = this.duration;
					this.playing = false;
					this.ended = true;
					this.updateSession();
				},
			})
		);
		view.setOnErrorListener(
			new MediaPlayer.OnErrorListener({
				onError: () => {
					this.fail();
					return true;
				},
			})
		);

		const headers = new java.util.HashMap<string, string>();
		if (token) headers.put('Authorization', 'Bearer ' + token);
		view.setVideoURI(android.net.Uri.parse(this.options.src), headers);
		return view;
	}

	private fail(): void {
		if (this.failed) return;
		this.pause();
		this.failed = true;
		this.ready = false;
		this.options.onerror?.();
	}

	/** Runs again whenever Android gives the view a new surface, such as after the app was in the background. */
	private prepared(player: android.media.MediaPlayer): void {
		this.player = player;
		this.duration = Math.max(player.getDuration(), 0) / 1000;
		this.width = player.getVideoWidth();
		this.height = player.getVideoHeight();
		if (this.position >= this.duration) this.position = 0;
		this.ready = true;
		this.buffering = false;

		// Seeking shows a frame before the video plays
		this.seekPlayer(Math.max(this.position, 0.001));
		this.openSession();
		if (this.playing) this.play();
	}

	/**
	 * Goes to the key frame before a position, or the one after it.
	 * Seeking to an exact position makes Android read the picture and sound from different places in turn, which stalls streamed videos.
	 */
	private seekPlayer(position: number, forward: boolean = false): void {
		const { SEEK_NEXT_SYNC, SEEK_PREVIOUS_SYNC } = android.media.MediaPlayer;
		this.player?.seekTo(Math.round(position * 1000), forward ? SEEK_NEXT_SYNC : SEEK_PREVIOUS_SYNC);
	}

	private tick(): void {
		if (!this.view || !this.ready || !this.playing || !this.view.isPlaying()) return;
		this.position = Math.min(this.view.getCurrentPosition() / 1000, this.duration);
	}

	play(): void {
		this.playing = true;
		if (!this.ready) return;

		const { AUDIOFOCUS_REQUEST_GRANTED } = android.media.AudioManager;
		this.hasFocus ||= this.audioManager.requestAudioFocus(this.focusRequest) == AUDIOFOCUS_REQUEST_GRANTED;
		if (!this.hasFocus) {
			this.playing = false;
			return;
		}

		if (this.ended) {
			this.position = 0;
			this.seekPlayer(0);
		}
		this.ended = false;
		this.view!.start();
		this.updateSession();
	}

	pause(): void {
		this.resumesOnFocus = false;
		this.playing = false;
		if (!this.ready) return;
		this.view!.pause();
		this.updateSession();
	}

	toggle(): void {
		if (this.playing) this.pause();
		else this.play();
	}

	/**
	 * @param position In seconds
	 * @param forward Whether to land after the position rather than before it, when it isn't at a key frame
	 */
	seek(position: number, forward: boolean = false): void {
		if (!this.ready) return;
		this.position = Math.min(Math.max(position, 0), this.duration);
		this.ended = false;
		this.seekPlayer(this.position, forward);
		this.updateSession();
	}

	/** @param by In seconds, which is negative to go back */
	skip(by: number): void {
		// Landing before the position could be where the video already is, when key frames are far apart
		const isNearEnd = this.position + by > this.duration - skipDuration.seconds;
		this.seek(this.position + by, by > 0 && !isNearEnd);
	}

	/** @param index Which of the video's sound tracks to play, in the file's order */
	selectAudio(index: number): void {
		if (!this.player || !this.ready) return;
		const { MEDIA_TRACK_TYPE_AUDIO } = android.media.MediaPlayer.TrackInfo;
		const tracks = Array.from(this.player.getTrackInfo());
		const track = tracks.findIndex(
			(info, i) =>
				info.getTrackType() == MEDIA_TRACK_TYPE_AUDIO &&
				tracks.slice(0, i).filter(other => other.getTrackType() == MEDIA_TRACK_TYPE_AUDIO).length == index
		);
		if (track != -1 && track != this.player.getSelectedTrack(MEDIA_TRACK_TYPE_AUDIO)) this.player.selectTrack(track);
	}

	private changeFocus(change: number): void {
		const { AUDIOFOCUS_GAIN, AUDIOFOCUS_LOSS, AUDIOFOCUS_LOSS_TRANSIENT } = android.media.AudioManager;

		if (change == AUDIOFOCUS_GAIN) {
			this.hasFocus = true;
			if (this.resumesOnFocus) this.play();
			this.resumesOnFocus = false;
			return;
		}

		// Android lowers the volume by itself for short sounds
		if (change != AUDIOFOCUS_LOSS && change != AUDIOFOCUS_LOSS_TRANSIENT) return;

		if (change == AUDIOFOCUS_LOSS) this.hasFocus = false;
		const resumes = this.playing && change == AUDIOFOCUS_LOSS_TRANSIENT;
		this.pause();
		this.resumesOnFocus = resumes;
	}

	private openSession(): void {
		const { title, subtitle, onnext, onprevious } = this.options;

		this.session ??= new SystemMediaSession(
			{ title, subtitle, duration: this.duration },
			{
				play: () => this.play(),
				pause: () => this.pause(),
				seek: position => this.seek(position),
				forward: () => this.skip(skipDuration.seconds),
				rewind: () => this.skip(-skipDuration.seconds),
				next: onnext,
				previous: onprevious,
			}
		);
		this.updateSession();
	}

	private updateSession(): void {
		this.session?.update(this.playing, this.position);
	}

	/** Stops playing for good. */
	close(): void {
		for (const clean of this.cleanup.splice(0)) clean();
		this.playing = false;
		this.ready = false;
		this.view?.stopPlayback();
		this.audioManager.abandonAudioFocusRequest(this.focusRequest);
		this.session?.close();
	}
}
