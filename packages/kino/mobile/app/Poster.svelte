<script lang="ts">
	import { imageURL } from '@axium/kino/client';
	import type { ImageSize, ImageType } from '@axium/kino/common';
	import Icon from '@axium/mobile/components/Icon';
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
	const source = $derived(imageURL(path, type, size) ?? null);
</script>

<gridLayout {...rest} class="Poster" {width} {height} borderRadius={radius}>
	<Icon icon={type == 'poster' ? film : photoFilm} size={28} class="subtle" horizontalAlignment="center" verticalAlignment="middle" />
	<image src={source} stretch="aspectFill" borderRadius={radius} />
	{@render children?.()}
</gridLayout>

<style>
	.Poster {
		background-color: var(--bg-alt);
	}
</style>
