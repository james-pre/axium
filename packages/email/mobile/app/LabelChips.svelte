<script lang="ts">
	import { backgroundColor, textColor } from '@axium/mobile/color';
	import { store } from './store.svelte';

	const { ids, ...rest }: { ids: string[]; [key: string]: unknown } = $props();
</script>

<stackLayout orientation="horizontal" {...rest}>
	{#each store.settings.labels.filter(({ id }) => ids.includes(id)) as { id, name, color } (id)}
		<label class="label" text={name} style="background-color: {backgroundColor(color)}; color: {textColor(color)}" maxLines={1} />
	{/each}
</stackLayout>

<style>
	.label {
		margin: 2 6 0 0;
		padding: 1 8;
		max-width: 120;
		font-size: 12;
		border-radius: 9;
	}
</style>
