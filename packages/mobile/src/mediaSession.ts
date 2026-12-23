import { Utils } from '@nativescript/core';

export interface MediaInfo {
	title?: string;
	subtitle?: string;
	/** In seconds */
	duration: number;
}

/** What headphones, the lock screen and other devices can ask for */
export interface MediaControls {
	play(): void;
	pause(): void;
	/** @param position In seconds */
	seek(position: number): void;
	forward(): void;
	rewind(): void;
	next?(this: void): void;
	previous?(this: void): void;
}

@NativeClass()
class SessionCallback extends android.media.session.MediaSession.Callback {
	declare controls: MediaControls;

	onPlay(): void {
		this.controls.play();
	}

	onPause(): void {
		this.controls.pause();
	}

	onStop(): void {
		this.controls.pause();
	}

	onSeekTo(position: number): void {
		this.controls.seek(Number(position) / 1000);
	}

	onFastForward(): void {
		this.controls.forward();
	}

	onRewind(): void {
		this.controls.rewind();
	}

	onSkipToNext(): void {
		this.controls.next?.();
	}

	onSkipToPrevious(): void {
		this.controls.previous?.();
	}
}

/** Tells Android what is playing, so it can be controlled from outside of the app. */
export class SystemMediaSession {
	private readonly session: android.media.session.MediaSession;
	private readonly actions: number;

	constructor({ title = '', subtitle = '', duration }: MediaInfo, controls: MediaControls) {
		const { MediaMetadata } = android.media;
		const { MediaSession, PlaybackState } = android.media.session;

		this.actions =
			PlaybackState.ACTION_PLAY |
			PlaybackState.ACTION_PAUSE |
			PlaybackState.ACTION_PLAY_PAUSE |
			PlaybackState.ACTION_SEEK_TO |
			PlaybackState.ACTION_FAST_FORWARD |
			PlaybackState.ACTION_REWIND;
		if (controls.next) this.actions |= PlaybackState.ACTION_SKIP_TO_NEXT;
		if (controls.previous) this.actions |= PlaybackState.ACTION_SKIP_TO_PREVIOUS;

		const callback = new SessionCallback();
		callback.controls = controls;

		this.session = new MediaSession(Utils.android.getApplicationContext(), 'media');
		this.session.setCallback(callback);
		this.session.setMetadata(
			new MediaMetadata.Builder()
				.putString(MediaMetadata.METADATA_KEY_TITLE, title)
				.putString(MediaMetadata.METADATA_KEY_ARTIST, subtitle)
				.putLong(MediaMetadata.METADATA_KEY_DURATION, Math.round(duration * 1000))
				.build()
		);
		this.session.setActive(true);
	}

	/** @param position In seconds */
	update(playing: boolean, position: number): void {
		const { PlaybackState } = android.media.session;

		this.session.setPlaybackState(
			new PlaybackState.Builder()
				.setActions(this.actions)
				.setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED, Math.round(position * 1000), playing ? 1 : 0)
				.build()
		);
	}

	close(): void {
		this.session.release();
	}
}
