<script lang="ts">
	import { origin } from '@axium/client';
	import { colorHashRGB } from '@axium/core/color';

	let {
		path,
		name,
		class: className,
		isDefault = $bindable(),
	}: {
		/** Where the server has the picture, such as `/raw/pfp/:id` */
		path: string;
		/** Decides the initial and color shown without a picture */
		name: string;
		class?: string;
		isDefault?: boolean;
	} = $props();

	const defaultImage = $derived(
		`data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 50 50" style="background-color:${colorHashRGB(name ?? '\0')};display:flex;align-items:center;justify-content:center;">
		<text x="23" y="28" style="font-family:sans-serif;font-weight:bold;" fill="white">${(name.replaceAll(/\W/g, '') || '?')[0]}</text>
	</svg>`.replaceAll(/[\t\n]/g, '')
	);

	let src = $derived(origin + path);
</script>

<img
	class={['ProfilePicture', className]}
	{src}
	alt={name}
	onerror={() => {
		isDefault = true;
		src = defaultImage;
	}}
/>

<style>
	.ProfilePicture {
		width: var(--size, 2em);
		height: var(--size, 2em);
		border-radius: 50%;
		border: 1px solid #8888;
		vertical-align: middle;
		margin-right: 0.5em;
		object-fit: cover;
		/* see https://drafts.csswg.org/css-image-animation-1/ */
		image-animation: stopped;
	}
</style>
