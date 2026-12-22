<!--
	@component
	A round picture from the server, or the first letter of `name` on a color made from it when there is none.
-->

<script lang="ts">
	import { colorHashRGB } from '@axium/core/color';
	import { cachedPicture, downloadPicture, isPictureCurrent } from '@axium/mobile/pictures';
	import type { ImageSource } from '@nativescript/core';

	const {
		route,
		name,
		size = 48,
		version = 0,
		changed,
		...rest
	}: {
		/** Where the server has the picture, or `null` when there is none */
		route: string | null;
		name: string;
		/** The diameter, in device-independent pixels */
		size?: number;
		/** Changing this loads the picture again */
		version?: number;
		/** When the picture last changed, so a current cached one isn't downloaded again */
		changed?: Date;
		[key: string]: unknown;
	} = $props();

	const initial = $derived((/[^ -/:-@[-`{-~]/.exec(name)?.[0] ?? '?').toUpperCase());

	let picture = $state.raw<ImageSource | null>(null);

	/** Shows the cached picture right away, then the downloaded one, keeping the cached one when downloading fails */
	async function load(from: string): Promise<void> {
		picture = cachedPicture(from);
		if (changed && isPictureCurrent(from, changed)) return;
		const downloaded = await downloadPicture(from, changed);
		if (downloaded !== undefined && from == route) picture = downloaded;
	}

	$effect(() => {
		void version;
		if (route) void load(route);
		else picture = null;
	});
</script>

{#if picture}
	<image {...rest} src={picture} width={size} height={size} borderRadius={size / 2} stretch="aspectFill" />
{:else}
	<label
		{...rest}
		class="initial"
		text={initial}
		width={size}
		height={size}
		borderRadius={size / 2}
		fontSize={size / 2.2}
		backgroundColor={colorHashRGB(name || '\0')}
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
