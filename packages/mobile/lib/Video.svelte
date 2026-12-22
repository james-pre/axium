<script lang="ts">
	import { token } from '@axium/client/requests';
	import arrowRotateRight from '@axium/mobile/icons/arrow-rotate-right';
	import pause from '@axium/mobile/icons/pause';
	import play from '@axium/mobile/icons/play';
	import { text } from '@james-pre/locales';
	import type { CreateViewEventData } from '@nativescript/core';
	import { onDestroy } from 'svelte';
	import { duration as formatDuration } from 'utilium/format';
	import Icon from './Icon.svelte';
	import ProgressRing from './ProgressRing.svelte';

	const {
		src,
		onerror,
		...rest
	}: {
		/** Played as it downloads, using the account's session */
		src: string;
		/** Runs when the video can't be played */
		onerror?(): void;
		[key: string]: unknown;
	} = $props();

	/** How long the controls stay over a playing video, in milliseconds */
	const hideDelay = 3000;

	let video: android.widget.VideoView | undefined, hideTimer: ReturnType<typeof setTimeout> | undefined;

	let ready = $state(false),
		buffering = $state(false),
		playing = $state(false),
		ended = $state(false),
		controls = $state(true),
		/** In milliseconds */
		position = $state(0),
		/** In milliseconds */
		duration = $state(0);

	function create(event: CreateViewEventData): void {
		const { MediaPlayer } = android.media;
		video = new android.widget.VideoView(event.context);

		video.setOnPreparedListener(
			new MediaPlayer.OnPreparedListener({
				onPrepared() {
					duration = Math.max(video!.getDuration(), 0);
					ready = true;
					// Seeking shows a frame before the video plays
					video!.seekTo(position || 1);
				},
			})
		);
		video.setOnInfoListener(
			new MediaPlayer.OnInfoListener({
				onInfo(_, what) {
					if (what == MediaPlayer.MEDIA_INFO_BUFFERING_START) buffering = true;
					if (what == MediaPlayer.MEDIA_INFO_BUFFERING_END) buffering = false;
					return false;
				},
			})
		);
		video.setOnCompletionListener(
			new MediaPlayer.OnCompletionListener({
				onCompletion() {
					position = duration;
					playing = false;
					ended = true;
					showControls();
				},
			})
		);
		video.setOnErrorListener(
			new MediaPlayer.OnErrorListener({
				onError() {
					onerror?.();
					return true;
				},
			})
		);

		const headers = new java.util.HashMap<string, string>();
		if (token) headers.put('Authorization', 'Bearer ' + token);
		video.setVideoURI(android.net.Uri.parse(src), headers);
		event.view = video;
	}

	function showControls(): void {
		controls = true;
		clearTimeout(hideTimer);
		if (playing) hideTimer = setTimeout(() => (controls = false), hideDelay);
	}

	function toggleControls(): void {
		if (!controls || !playing) return showControls();
		clearTimeout(hideTimer);
		controls = false;
	}

	function togglePlaying(): void {
		if (!video || !ready) return;
		if (playing) video.pause();
		else {
			if (ended) video.seekTo(0);
			video.start();
		}
		playing = !playing;
		ended = false;
		showControls();
	}

	/** The slider also reports the positions it is given while the video plays. */
	function seek(value: number): void {
		const target = Math.round(value);
		if (!video || !ready || target == position) return;
		position = target;
		ended = false;
		video.seekTo(target);
		showControls();
	}

	const ticking = setInterval(() => {
		if (!video) return;
		// Android stops the video when the app goes to the background
		playing = video.isPlaying();
		if (playing) position = Math.min(video.getCurrentPosition(), duration);
		else if (!controls) showControls();
	}, 250);

	onDestroy(() => {
		clearInterval(ticking);
		clearTimeout(hideTimer);
		video?.stopPlayback();
	});
</script>

<gridLayout {...rest} class="Video">
	<placeholder oncreatingView={create} horizontalAlignment="center" verticalAlignment="middle" />
	<gridLayout class="surface" ontap={toggleControls} />

	{#if !ready || buffering}
		<ProgressRing size={48} horizontalAlignment="center" verticalAlignment="middle" />
	{:else if controls}
		<gridLayout
			class="toggle"
			horizontalAlignment="center"
			verticalAlignment="middle"
			accessible
			accessibilityRole="button"
			accessibilityLabel={text(playing ? 'mobile.video.pause' : 'mobile.video.play')}
			ontap={togglePlaying}
		>
			<Icon
				icon={ended ? arrowRotateRight : playing ? pause : play}
				size={26}
				horizontalAlignment="center"
				verticalAlignment="middle"
			/>
		</gridLayout>
	{/if}

	{#if ready && controls}
		<gridLayout class="timeline" rows="auto" columns="auto, *, auto" verticalAlignment="bottom">
			<label col="0" class="time" text={formatDuration(position / 1000)} verticalAlignment="middle" />
			<slider
				col="1"
				minValue={0}
				maxValue={duration || 1}
				value={position}
				onvalueChange={event => seek(event.object.value)}
				verticalAlignment="middle"
			/>
			<label col="2" class="time" text={formatDuration(duration / 1000)} verticalAlignment="middle" />
		</gridLayout>
	{/if}
</gridLayout>

<style>
	.surface {
		background-color: transparent;
	}

	.toggle {
		width: 64;
		height: 64;
		border-radius: 32;
		background-color: var(--bg-elevated);
	}

	.timeline {
		margin: 12;
		padding: 8 16;
		border-radius: 12;
		background-color: var(--bg-elevated);
	}

	.time {
		font-size: 14;
	}

	slider {
		color: var(--fg-accent);
		background-color: var(--fg-accent);
	}
</style>
