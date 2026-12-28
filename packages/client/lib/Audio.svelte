<script lang="ts">
	import type { IconName } from '@axium/client/icons';
	import { text } from '@axium/client/locales';
	import type { Snippet } from 'svelte';
	import Icon from './Icon.svelte';
	import MediaControls from './MediaControls.svelte';
	import { getMetadata, MediaState, type MediaPicture, type MediaProps } from './reactive/media.svelte.js';

	interface Props extends MediaProps {
		cover?: boolean;
		extraControls?: Snippet;
	}

	const { cover: showCover, autoplay, extraControls, ...rest }: Props = $props();

	const id = $props.id();

	let picture = $state<MediaPicture>(),
		pictureURL = $state<string>(),
		audioInfo = $state<[IconName, (string | number | null)?][]>([]);

	const media = new MediaState();

	$effect(() => {
		getMetadata(rest).then(result => {
			if (!result) return;
			picture = result.picture;
			pictureURL = result.pictureURL;
			const { common } = result.metadata;
			audioInfo = [
				['music', common.title],
				['album', common.album],
				['user-music', common.artist],
				['hashtag', common.track.no],
				['compact-disc', common.disk.no],
			] as const;

			if ('mediaSession' in navigator) {
				navigator.mediaSession.metadata = new MediaMetadata({
					title: common.title,
					album: common.album,
					artist: common.artist,
					artwork: pictureURL && picture ? [{ src: pictureURL, type: picture.format }] : [],
				});
				media.attachToSession();
			}
		});
	});
</script>

<div class="Audio" onkeydown={media.keydown}>
	{#if showCover}
		<div class="audio-cover" onclick={media.click}>
			{#if picture}
				<img src={pictureURL} alt={picture.description} />
			{:else}
				<Icon i="music-note" --size="50px" />
			{/if}
		</div>
	{/if}

	<audio
		src={rest.src}
		bind:currentTime={media.currentTime}
		bind:duration={media.duration}
		bind:volume={media.volume}
		bind:paused={media.paused}
		bind:muted={media.muted}
		bind:buffered={media.buffered}
		bind:playbackRate={media.playbackRate}
		bind:ended={media.ended}
		{autoplay}
	></audio>
	<MediaControls {media}>
		{#if extraControls}{@render extraControls()}{/if}
		{#if audioInfo.some(([, value]) => !!value)}
			<button class="reset icon-text" command="show-modal" commandfor="{id}:audio-info">
				<Icon i="regular/circle-info" />
			</button>
		{/if}
	</MediaControls>
</div>

<dialog id="{id}:audio-info">
	<div class="audio-info">
		{#each audioInfo as [icon, value]}
			{#if value}
				<div class="icon-text">
					<Icon i={icon} />
					<span>{value}</span>
				</div>
			{/if}
		{/each}
	</div>
	<button command="close" commandfor="{id}:audio-info">{text('generic.done')}</button>
</dialog>

<style>
	.Audio {
		display: flex;
		flex-direction: column;
		align-items: center;
		width: 100%;
		max-width: 512px;

		:global(.MediaControls) {
			width: 100%;
			margin-top: 1em;
		}
	}

	.audio-cover {
		width: 100%;
		aspect-ratio: 1/1;
		background-color: var(--bg-alt);
		border-radius: 1em;
		display: flex;
		flex-direction: column;
		gap: 1em;
		align-items: center;
		justify-content: center;
		overflow: hidden;

		img {
			width: 100%;
			height: 100%;
			object-fit: scale-down;
		}
	}

	.audio-info {
		display: flex;
		flex-direction: column;
		gap: 0.5em;
		margin-bottom: 1em;
	}
</style>
