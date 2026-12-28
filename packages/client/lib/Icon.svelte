<script lang="ts">
	import type { IconName } from '@axium/client/icons';
	import type { SVGAttributes } from 'svelte/elements';
	const { i, title, ...rest }: { i: IconName; title?: string } & SVGAttributes<SVGSVGElement> = $props();
	const [style, id] = $derived(i.includes('/') ? i.split('/') : ['solid', i]);
	const href = $derived(`/icons/${style}.svg#${id}`);
</script>

<svg {...rest} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="1em" height="1em" class={['Icon', rest.class]}>
	{#if title}<title>{title}</title>{/if}
	<use {href} />
</svg>

<style>
	svg {
		width: var(--size, 1em);
		height: var(--size, 1em);
		display: inline-block;
		flex-shrink: 0;
		fill: var(--fill, hsl(var(--hue) 0 var(--fg-light)));
		user-select: none;
	}
</style>
