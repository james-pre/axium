<script lang="ts">
	import { ProgressReporter } from '@axium/kino/client';
	import type { KinoEpisode } from '@axium/kino/common';
	import IconButton from '@axium/mobile/components/IconButton';
	import Video from '@axium/mobile/components/Video';
	import { enterFullscreen, PictureInPicture, useAnyOrientation, useLandscape } from '@axium/mobile/fullscreen.svelte';
	import arrowLeft from '@axium/mobile/icons/arrow-left';
	import backwardStep from '@axium/mobile/icons/backward-step';
	import forwardStep from '@axium/mobile/icons/forward-step';
	import windowRestore from '@axium/mobile/icons/window-restore';
	import { VideoPlayback } from '@axium/mobile/playback.svelte';
	import { attempt, toast } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { goBack } from '@nativescript-community/svelte-native';
	import { onDestroy, untrack } from 'svelte';
	import type { Playable } from './play';
	import Poster from './Poster.svelte';
	import { refresh, store } from './store.svelte';

	const { item: initial }: { item: Playable } = $props();

	/** How often progress is saved while playing */
	const reportInterval = Temporal.Duration.from({ seconds: 15 });

	let item = $state.raw(initial),
		adjacent = $state.raw<{ previous?: KinoEpisode; next?: KinoEpisode }>({}),
		loading = $state(false);

	const picture = new PictureInPicture();
	const leaveFullscreen = enterFullscreen();
	useLandscape();

	const previous = $derived(adjacent.previous?.upload ? adjacent.previous : undefined);
	const next = $derived(adjacent.next?.upload ? adjacent.next : undefined);

	function createPlayback(played: Playable): VideoPlayback {
		return new VideoPlayback({
			...played,
			subtitle: played.subtitle ?? '',
			autoplay: true,
			onsilent: () => toast(text('kino.mobile.no_sound')),
			...(played.load && {
				onprevious: () => previous && change(previous),
				onnext: () => next && change(next),
			}),
		});
	}

	let playback = $state.raw(createPlayback(initial));
	let reporter = new ProgressReporter(initial.target);

	function report(): void {
		if (playback.ready) void reporter.report(playback.position, playback.duration);
	}

	/** Shows another episode, saving how far this one got. */
	function change(episode: KinoEpisode): void {
		if (loading) return;
		loading = true;
		report();
		playback.pause();
		void attempt(async () => {
			try {
				const loaded = await item.load!(episode);
				adjacent = {};
				reporter = new ProgressReporter(loaded.target);
				playback = createPlayback(loaded);
				item = loaded;
			} finally {
				loading = false;
			}
		});
	}

	$effect(() => {
		const { adjacent: promise } = item;
		let current = true;
		promise?.then(
			episodes => current && (adjacent = episodes),
			error => console.warn('Could not load the episodes before and after this one:', error)
		);
		return () => (current = false);
	});

	/** Saves progress when playing starts or stops, and every so often in between. */
	$effect(() => {
		void playback.playing;
		if (!playback.ready) return;
		untrack(report);
		const timer = setInterval(report, reportInterval.total('milliseconds'));
		return () => clearInterval(timer);
	});

	$effect(() => {
		if (playback.height > playback.width) useAnyOrientation();
	});

	$effect(() => picture.enterOnLeave(playback.ready && playback.playing, playback.width, playback.height));

	onDestroy(() => {
		report();
		picture.close();
		leaveFullscreen();
		store.playing = false;
		void refresh().catch(error => console.warn('Could not refresh the library:', error));
	});
</script>

<page actionBarHidden class="Player" androidOverflowEdge="dont-apply">
	<gridLayout class="Player">
		{#key playback}
			<Video {playback} hideControls={picture.active}>
				{#snippet top()}
					<gridLayout rows="auto" columns="auto, *, auto" class="top" verticalAlignment="top">
						<IconButton col="0" icon={arrowLeft} label={text('mobile.back')} ontap={() => goBack()} />
						<stackLayout col="1" verticalAlignment="middle" marginLeft={8}>
							<label class="name" text={item.title} maxLines={1} />
							{#if item.subtitle}
								<label class="subtle" text={item.subtitle} maxLines={1} />
							{/if}
						</stackLayout>
						{#if picture.supported && playback.ready}
							<IconButton
								col="2"
								icon={windowRestore}
								label={text('mobile.video.picture_in_picture')}
								ontap={() => picture.enter(playback.width, playback.height)}
							/>
						{/if}
					</gridLayout>
				{/snippet}

				{#snippet actions()}
					{#if previous}
						<IconButton icon={backwardStep} label={text('kino.previous_episode')} ontap={() => change(previous)} />
					{/if}
					{#if next}
						<IconButton icon={forwardStep} label={text('kino.next_episode')} ontap={() => change(next)} />
					{/if}
				{/snippet}
			</Video>
		{/key}

		{#if playback.failed}
			<stackLayout class="failed" verticalAlignment="middle">
				<label class="error" text={text('kino.mobile.play_failed')} textWrap textAlignment="center" />
				<button
					class="secondary"
					text={text('kino.mobile.retry')}
					horizontalAlignment="center"
					marginTop={16}
					ontap={() => (playback = createPlayback({ ...item, start: playback.position }))}
				/>
			</stackLayout>
		{:else if playback.ended && next && !picture.active}
			<gridLayout rows="auto, auto, auto" columns="auto, *" class="next" ontap={() => change(next)}>
				<Poster rowSpan="3" col="0" path={next.still_path} type="still" size="w185" width={112} radius={6} marginRight={14} />
				<label row="0" col="1" class="subtle" text={text('kino.next_episode')} />
				<label row="1" col="1" class="name" text={next.name} textWrap maxLines={2} />
				<label
					row="2"
					col="1"
					class="subtle"
					text={text('kino.episode_code', { season: next.season_number, episode: next.episode_number })}
				/>
			</gridLayout>
		{/if}
	</gridLayout>
</page>

<style>
	.Player {
		background-color: black;
	}

	.top {
		margin: 12;
		padding: 4 8;
		border-radius: 12;
		background-color: var(--bg-elevated);
	}

	.name {
		color: var(--fg-strong);
		font-weight: bold;
	}

	.failed {
		padding: 24;
	}

	.next {
		horizontal-align: right;
		vertical-align: bottom;
		width: 340;
		margin: 0 24 84 24;
		padding: 12;
		border-radius: 12;
		background-color: var(--bg-menu);
		border-width: 1;
		border-color: var(--border-accent-color);
	}
</style>
