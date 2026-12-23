declare namespace android.media.session {
	class MediaSession {
		constructor(context: android.content.Context, tag: string);
		setCallback(callback: MediaSession.Callback): void;
		setMetadata(metadata: android.media.MediaMetadata): void;
		setPlaybackState(state: PlaybackState): void;
		setActive(active: boolean): void;
		release(): void;
	}

	namespace MediaSession {
		class Callback {
			onPlay(): void;
			onPause(): void;
			onStop(): void;
			onSeekTo(position: number): void;
			onFastForward(): void;
			onRewind(): void;
			onSkipToNext(): void;
			onSkipToPrevious(): void;
		}
	}

	class PlaybackState {
		static ACTION_PLAY: number;
		static ACTION_PAUSE: number;
		static ACTION_PLAY_PAUSE: number;
		static ACTION_SEEK_TO: number;
		static ACTION_FAST_FORWARD: number;
		static ACTION_REWIND: number;
		static ACTION_SKIP_TO_NEXT: number;
		static ACTION_SKIP_TO_PREVIOUS: number;
		static STATE_PLAYING: number;
		static STATE_PAUSED: number;
	}

	namespace PlaybackState {
		class Builder {
			setActions(actions: number): this;
			setState(state: number, position: number, speed: number): this;
			build(): PlaybackState;
		}
	}
}
