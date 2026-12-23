<script lang="ts">
	import type { ImageSize } from '@axium/kino/common';
	import ProgressBar from '@axium/mobile/components/ProgressBar';
	import Poster from './Poster.svelte';

	const {
		path,
		title,
		detail = '',
		failed = false,
		progress,
		width,
		size = 'w342',
		ontap,
		...rest
	}: {
		path?: string | null;
		title: string;
		detail?: string;
		/** Whether the detail tells of a problem */
		failed?: boolean;
		/** From 0 to 1, or `null` to show activity. Nothing is shown without it. */
		progress?: number | null;
		/** In device-independent pixels */
		width: number;
		size?: ImageSize;
		ontap(): void;
		[key: string]: unknown;
	} = $props();
</script>

<stackLayout {...rest} class="MediaCard" {width} {ontap}>
	<Poster {path} {width} {size}>
		{#if progress !== undefined}
			<ProgressBar value={progress} verticalAlignment="bottom" margin="0 6 6 6" />
		{/if}
	</Poster>
	<label class="card-title" text={title} maxLines={1} />
	<label class={failed ? 'card-detail error' : 'card-detail subtle'} text={detail} maxLines={1} />
</stackLayout>

<style>
	.card-title {
		font-size: 14;
		margin-top: 6;
	}

	.card-detail {
		font-size: 12;
	}
</style>
