<!--
	@component
	Shows a video with controls over it, which hide while it plays.
	Tapping shows or hides them, and double tapping either side skips.
-->

<script lang="ts">
	import arrowRotateLeft from '@axium/mobile/icons/arrow-rotate-left';
	import arrowRotateRight from '@axium/mobile/icons/arrow-rotate-right';
	import pause from '@axium/mobile/icons/pause';
	import play from '@axium/mobile/icons/play';
	import { skipDuration, VideoPlayback } from '@axium/mobile/playback.svelte';
	import { text } from '@james-pre/locales';
	import {
		AccessibilityRole,
		type CreateViewEventData,
		type TapGestureEventData,
		type TouchGestureEventData,
		type View,
	} from '@nativescript/core';
	import { onDestroy, type Snippet } from 'svelte';
	import { duration as formatDuration } from 'utilium/format';
	import Icon from './Icon.svelte';
	import ProgressRing from './ProgressRing.svelte';

	const {
		src,
		onerror,
		playback = new VideoPlayback({ src: src!, onerror }),
		hideControls = false,
		top,
		actions,
		captions,
		...rest
	}: {
		/** Played as it downloads, using the account's session. Not needed with `playback`. */
		src?: string;
		/** Runs when the video can't be played */
		onerror?(): void;
		/** Plays the video, for controlling it from outside. It is closed along with this component. */
		playback?: VideoPlayback;
		/** Shows only the video */
		hideControls?: boolean;
		/** Shown at the top along with the controls */
		top?: Snippet;
		/** Shown next to the timeline */
		actions?: Snippet;
		/** Shown over the video, given whether the controls are there too */
		captions?: Snippet<[hasControls: boolean]>;
		[key: string]: unknown;
	} = $props();

	/** How long the controls stay over a playing video */
	const hideDelay = Temporal.Duration.from({ seconds: 3 });

	/** How long a skip is shown for */
	const skipDelay = Temporal.Duration.from({ milliseconds: 700 });

	let hideTimer: ReturnType<typeof setTimeout> | undefined, skipTimer: ReturnType<typeof setTimeout> | undefined;

	let controls = $state(true),
		/** Where the timeline is being dragged to, in seconds */
		dragged = $state<number | null>(null),
		/** How far double taps in a row skipped, in seconds */
		skipped = $state(0),
		/** The space for the video, in device-independent pixels */
		space = $state({ width: 0, height: 0 });

	const shown = $derived(!hideControls && (controls || !playback.playing));
	const loading = $derived(!playback.failed && (!playback.ready || (playback.buffering && playback.playing)));
	const position = $derived(dragged ?? playback.position);

	/** How much to scale the video by so it fills the space */
	const scale = $derived(playback.width ? Math.min(space.width / playback.width, space.height / playback.height) : 0);

	function showControls(): void {
		controls = true;
		clearTimeout(hideTimer);
		hideTimer = setTimeout(() => dragged === null && (controls = false), hideDelay.total('milliseconds'));
	}

	/** Keeps the controls for a moment after the video starts, ends or stops. */
	$effect(() => {
		void playback.playing;
		showControls();
	});

	function toggleControls(): void {
		// The second tap of a double tap is also reported by itself
		if (skipped) return;
		if (!shown) return showControls();
		clearTimeout(hideTimer);
		controls = false;
	}

	function skip(by: number): void {
		playback.skip(by);
		if (controls) showControls();
	}

	function skipSide(event: TapGestureEventData): void {
		if (!playback.ready) return;
		const back = event.getX() < (event.object as View).getActualSize().width / 2;
		const by = back ? -skipDuration.seconds : skipDuration.seconds;

		playback.skip(by);
		skipped = Math.sign(skipped) == Math.sign(by) ? skipped + by : by;
		clearTimeout(skipTimer);
		skipTimer = setTimeout(() => (skipped = 0), skipDelay.total('milliseconds'));
	}

	/** Seeks once the timeline is let go of, since each seek has to load that part of the video. */
	function drag({ action }: TouchGestureEventData): void {
		if (action == 'down') {
			clearTimeout(hideTimer);
			dragged = playback.position;
		}
		if ((action != 'up' && action != 'cancel') || dragged === null) return;
		// The slider reports its last value after this event
		setTimeout(() => {
			if (dragged !== null) playback.seek(dragged);
			dragged = null;
			showControls();
		});
	}

	/** The slider also reports the positions it is given while the video plays. */
	function slide(value: number): void {
		if (dragged !== null) dragged = value / 1000;
		else if (Math.abs(value / 1000 - playback.position) > 1) playback.seek(value / 1000);
	}

	onDestroy(() => {
		clearTimeout(hideTimer);
		clearTimeout(skipTimer);
		playback.close();
	});
</script>

{#snippet round(col: number, icon: typeof play, size: number, label: string, ontap: () => void, amount?: number)}
	<gridLayout
		{col}
		class="round"
		width={size}
		height={size}
		borderRadius={size / 2}
		horizontalAlignment="center"
		verticalAlignment="middle"
		accessible
		accessibilityRole={AccessibilityRole.Button}
		accessibilityLabel={label}
		{ontap}
	>
		<Icon {icon} size={amount ? 28 : 26} horizontalAlignment="center" verticalAlignment="middle" />
		{#if amount}
			<label class="amount" text={String(amount)} horizontalAlignment="center" verticalAlignment="middle" />
		{/if}
	</gridLayout>
{/snippet}

<gridLayout {...rest} class="Video" onlayoutChanged={event => (space = (event.object as View).getActualSize())}>
	<placeholder
		width={scale ? playback.width * scale : '100%'}
		height={scale ? playback.height * scale : '100%'}
		oncreatingView={(event: CreateViewEventData) => (event.view = playback.createView(event.context))}
		horizontalAlignment="center"
		verticalAlignment="middle"
	/>
	{@render captions?.(shown && playback.ready)}
	<gridLayout class="surface" ontap={toggleControls} ondoubleTap={skipSide} />

	{#if skipped && !hideControls}
		<label
			class="skipped"
			text={text(skipped < 0 ? 'mobile.video.skipped_back' : 'mobile.video.skipped_forward', { seconds: Math.abs(skipped) })}
			horizontalAlignment={skipped < 0 ? 'left' : 'right'}
			verticalAlignment="middle"
			isUserInteractionEnabled={false}
		/>
	{/if}

	{#if loading}
		<ProgressRing size={48} horizontalAlignment="center" verticalAlignment="middle" />
	{:else if shown && playback.ready}
		<gridLayout rows="auto" columns="auto, 124, auto" horizontalAlignment="center" verticalAlignment="middle">
			{@render round(
				0,
				arrowRotateLeft,
				52,
				text('mobile.video.skip_back', { seconds: skipDuration.seconds }),
				() => skip(-skipDuration.seconds),
				skipDuration.seconds
			)}
			{@render round(
				1,
				playback.ended ? arrowRotateRight : playback.playing ? pause : play,
				68,
				text(playback.playing ? 'mobile.video.pause' : 'mobile.video.play'),
				() => playback.toggle()
			)}
			{@render round(
				2,
				arrowRotateRight,
				52,
				text('mobile.video.skip_forward', { seconds: skipDuration.seconds }),
				() => skip(skipDuration.seconds),
				skipDuration.seconds
			)}
		</gridLayout>
	{/if}

	{#if shown || playback.failed}
		{@render top?.()}
	{/if}

	{#if shown && playback.ready}
		<gridLayout class="timeline" rows="auto" columns="auto, *, auto, auto" verticalAlignment="bottom">
			<label col="0" class="time" text={formatDuration(position)} verticalAlignment="middle" />
			<slider
				col="1"
				minValue={0}
				maxValue={Math.round(playback.duration * 1000) || 1}
				value={Math.round(position * 1000)}
				onvalueChange={event => slide(event.object.value)}
				ontouch={drag}
				verticalAlignment="middle"
			/>
			<label col="2" class="time" text={formatDuration(playback.duration)} verticalAlignment="middle" />
			<stackLayout col="3" orientation="horizontal" verticalAlignment="middle">
				{@render actions?.()}
			</stackLayout>
		</gridLayout>
	{/if}
</gridLayout>

<style>
	.surface {
		background-color: transparent;
	}

	.round {
		background-color: var(--bg-elevated);
	}

	.amount {
		font-size: 10;
		font-weight: bold;
	}

	.skipped {
		margin: 0 48;
		padding: 10 16;
		border-radius: 20;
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
