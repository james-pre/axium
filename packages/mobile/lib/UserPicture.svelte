<script lang="ts">
	import { prefix, token } from '@axium/client/requests';
	import { colorHashRGB } from '@axium/core/color';
	import { Http, type ImageSource } from '@nativescript/core';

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

	async function load(userId: string): Promise<void> {
		picture = await Http.getImage({
			url: new URL(`/raw/pfp/${userId}`, prefix).href,
			method: 'GET',
			headers: token ? { Authorization: 'Bearer ' + token } : {},
		}).catch(() => null);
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
		vertical-alignment: center;
	}
</style>
