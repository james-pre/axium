<script lang="ts">
	import { imageURL } from '@axium/kino/client';
	import type { ImageSize, ImageType } from '@axium/kino/common';
	import Icon from '@axium/mobile/components/Icon';
	import SavedImage from '@axium/mobile/components/SavedImage';
	import film from '@axium/mobile/icons/film';
	import photoFilm from '@axium/mobile/icons/photo-film';
	import type { Snippet } from 'svelte';

	const {
		path,
		type = 'poster',
		size,
		width,
		radius = 8,
		children,
		...rest
	}: {
		path?: string | null;
		type?: ImageType;
		size: ImageSize;
		/** In device-independent pixels */
		width: number;
		/** In device-independent pixels */
		radius?: number;
		/** Shown over the picture */
		children?: Snippet;
		[key: string]: unknown;
	} = $props();

	const height = $derived(type == 'poster' ? width * 1.5 : (width * 9) / 16);
</script>

<gridLayout {...rest} class="Poster" {width} {height} borderRadius={radius}>
	<Icon icon={type == 'poster' ? film : photoFilm} size={28} class="subtle" horizontalAlignment="center" verticalAlignment="middle" />
	<SavedImage url={imageURL(path, type, size)} stretch="aspectFill" borderRadius={radius} />
	{@render children?.()}
</gridLayout>

<style>
	.Poster {
		background-color: var(--bg-alt);
	}
</style>
