<script lang="ts">
	import { loadedModels, memoryBars, type MemorySegment } from '@axium/ai/client/models';
	import type * as ai from '@axium/ai/common';
	import { text } from '@james-pre/locales';
	import { bytes } from 'utilium/format';

	const { memory, models }: { memory: ai.DRAM; models: ai.Model[] } = $props();

	const loaded = $derived(loadedModels(models));
	const bars = $derived(memoryBars(memory, models));

	/** Shades that tell loaded models apart */
	const shades = ['var(--fg-strong)', 'var(--border-elevated-color)', 'var(--border-strong-color)', 'var(--fg-accent)'];

	function shade({ index }: Pick<MemorySegment, 'index'>): string {
		return index === undefined ? 'var(--border-accent-color)' : shades[index % shades.length];
	}

	/** Column widths for the used parts and what is free, in proportion to their sizes */
	function columns(segments: MemorySegment[], used: number, total: number): string {
		const sizes = [...segments.map(segment => segment.size), Math.max(total - used, 0)];
		return sizes.map(size => `${Math.max((size / total) * 1000, 0.001).toFixed(3)}*`).join(', ');
	}
</script>

<stackLayout class="card">
	{#each bars as { name, used, total, segments }}
		<stackLayout class="device">
			<gridLayout columns="*, auto">
				<label col="0" text={name} maxLines={1} />
				<label col="1" class="subtle" text="{bytes(used)} / {bytes(total)}" />
			</gridLayout>
			<gridLayout class="bar" columns={columns(segments, used, total)}>
				{#each segments as segment, index}
					<stackLayout col={index} style="background-color: {shade(segment)}" />
				{/each}
			</gridLayout>
		</stackLayout>
	{/each}

	{#if loaded.length}
		<wrapLayout class="legend">
			{#each loaded as model, index}
				<stackLayout orientation="horizontal" class="entry">
					<stackLayout class="swatch" style="background-color: {shade({ index })}" />
					<label text={model.name} fontSize={13} />
				</stackLayout>
			{/each}
			<stackLayout orientation="horizontal" class="entry">
				<stackLayout class="swatch" style="background-color: {shade({})}" />
				<label text={text('ai.ram.other')} fontSize={13} />
			</stackLayout>
		</wrapLayout>
	{/if}
</stackLayout>

<style>
	.device {
		margin-bottom: 8;
	}

	.bar {
		height: 10;
		margin-top: 6;
		border-radius: 5;
		background-color: var(--bg-menu);
	}

	.legend {
		margin-top: 4;
	}

	.entry {
		margin-right: 16;
	}

	.swatch {
		width: 10;
		height: 10;
		margin-right: 6;
		border-radius: 5;
		vertical-align: middle;
	}
</style>
