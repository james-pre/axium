<script lang="ts">
	import { colorHashRGB } from '@axium/core/color';
	import { cachedPicture, downloadPicture } from '@axium/mobile/pictures';
	import type { ImageSource } from '@nativescript/core';

	const {
		user,
		size = 48,
		version = 0,
		...rest
	}: {
		user: { id: string; name: string };
		/** The diameter, in device-independent pixels */
		size?: number;
		/** Changing this loads the picture again */
		version?: number;
		[key: string]: unknown;
	} = $props();

	let picture = $state.raw<ImageSource | null>(null);

	/** Shows the cached picture right away, then the downloaded one, keeping the cached one when downloading fails */
	async function load(userId: string): Promise<void> {
		picture = cachedPicture(userId);
		const downloaded = await downloadPicture(userId);
		if (downloaded !== undefined) picture = downloaded;
	}

	$effect(() => {
		void version;
		void load(user.id);
	});
</script>

{#if picture}
	<image {...rest} src={picture} width={size} height={size} borderRadius={size / 2} stretch="aspectFill" />
{:else}
	<label
		{...rest}
		class="initial"
		text={(user.name.replaceAll(/\W/g, '') || '?')[0].toUpperCase()}
		width={size}
		height={size}
		borderRadius={size / 2}
		fontSize={size / 2.2}
		backgroundColor={colorHashRGB(user.name || '\0')}
	/>
{/if}

<style>
	.initial {
		color: white;
		font-weight: bold;
		text-align: center;
		vertical-align: middle;
	}
</style>
