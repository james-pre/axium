<script lang="ts">
	import { audioLabels, cuesAt, getCues, ProgressReporter, type Cue } from '@axium/kino/client';
	import type { KinoEpisode } from '@axium/kino/common';
	import { SubtitlesState } from '@axium/kino/subtitles';
	import IconButton from '@axium/mobile/components/IconButton';
	import Video from '@axium/mobile/components/Video';
	import { enterFullscreen, PictureInPicture, useAnyOrientation, useLandscape } from '@axium/mobile/fullscreen.svelte';
	import arrowLeft from '@axium/mobile/icons/arrow-left';
	import backwardStep from '@axium/mobile/icons/backward-step';
	import closedCaptioning from '@axium/mobile/icons/closed-captioning';
	import forwardStep from '@axium/mobile/icons/forward-step';
	import plus from '@axium/mobile/icons/plus';
	import trash from '@axium/mobile/icons/trash';
	import windowRestore from '@axium/mobile/icons/window-restore';
	import { VideoPlayback } from '@axium/mobile/playback.svelte';
	import { attempt, errorMessage, onBack, showMenu, toast } from '@axium/mobile/ui';
	import * as locales from '@james-pre/locales';
	import { text } from '@james-pre/locales';
	import { goBack } from '@nativescript-community/svelte-native';
	import { onDestroy, untrack } from 'svelte';
	import { pickSubtitles } from './pickSubtitles';
	import Captions from './Captions.svelte';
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

	function createSubtitles({ target }: Playable): SubtitlesState {
		const created = new SubtitlesState(
			target.type == 'movie' ? target : { type: 'episode', id: target.id, season: target.season, episode: target.episode },
			store.user!.id
		);
		created.load().catch(error => console.warn('Could not load the subtitles:', error));
		return created;
	}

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
	let subtitles = $state.raw(createSubtitles(initial)),
		cues = $state.raw<Cue[]>([]),
		audio = $state(0);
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
				subtitles = createSubtitles(loaded);
				audio = 0;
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

	$effect(() => {
		const { selected } = subtitles;
		cues = [];
		if (!selected) return;
		let current = true;
		getCues(selected.id).then(
			loaded => current && (cues = loaded),
			error => current && toast(errorMessage(error))
		);
		return () => (current = false);
	});

	function chooseAudio(index: number): void {
		audio = index;
		playback.selectAudio(index);
	}

	async function addSubtitles(): Promise<void> {
		const added = await pickSubtitles();
		if (added) await subtitles.add(added);
	}

	function showTracks(): Promise<void> {
		const { selected } = subtitles;
		const canDelete = !!selected?.userId && (store.user?.isAdmin || store.user?.id == selected.userId);

		return showMenu(
			...(subtitles.audio.length > 1
				? [
						{ header: text('kino.audio.title') },
						...audioLabels(subtitles.audio, locales.current).map((label, index) => ({
							text: label,
							selected: index == audio,
							action: () => chooseAudio(index),
						})),
					]
				: []),
			{ header: text('kino.subtitles.title') },
			{ text: text('kino.subtitles.off'), selected: !selected, action: () => subtitles.choose(null) },
			...subtitles.list.map(track => ({
				text: subtitles.labels.get(track)!,
				selected: track.id == selected?.id,
				action: () => (track.available ? subtitles.choose(track) : toast(text('kino.subtitles.unavailable'))),
			})),
			store.options.upload && { icon: plus, text: text('kino.subtitles.add'), action: addSubtitles },
			canDelete && { icon: trash, danger: true, text: text('kino.subtitles.delete'), action: () => subtitles.remove(selected) }
		);
	}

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

	onDestroy(
		onBack(() => {
			goBack();
			return true;
		})
	);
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

				{#snippet captions(hasControls: boolean)}
					<Captions cues={cuesAt(cues, playback.position)} raised={hasControls} />
				{/snippet}

				{#snippet actions()}
					{#if subtitles.list.length || subtitles.audio.length > 1 || store.options.upload}
						<IconButton icon={closedCaptioning} label={text('kino.subtitles.title')} ontap={showTracks} />
					{/if}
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
