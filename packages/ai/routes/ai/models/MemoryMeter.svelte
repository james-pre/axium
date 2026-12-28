<script lang="ts">
	import { loadedModels, memoryBars } from '@axium/ai/client/models';
	import type * as ai from '@axium/ai/common';
	import { text } from '@axium/client';

	const { memory, models }: { memory: ai.DRAM; models: ai.Model[] } = $props();

	const loaded = $derived(loadedModels(models));
	const bars = $derived(memoryBars(memory, models));
</script>

<div class="MemoryMeter">
	{#each bars as { name, total, used, segments }}
		<div class="device">
			<div class="label">
				<span>{name}</span>
				<span class="subtle">{used.toLocaleString()}/{total.toLocaleString()}</span>
			</div>
			<div class="bar">
				{#each segments as segment}
					<div
						class={['segment', segment.index === undefined ? 'other' : 'model']}
						style:width="{(Number(segment.size) / Number(total)) * 100}%"
						style:--index={segment.index ?? 0}
						title="{segment.label}: {segment.size.toLocaleString()}"
					></div>
				{/each}
			</div>
		</div>
	{/each}

	{#if loaded.length}
		<div class="legend">
			{#each loaded as model, index}
				<span class="item"><span class="swatch segment model" style:--index={index}></span>{model.name}</span>
			{/each}
			<span class="item"><span class="swatch segment other"></span>{text('ai.ram.other')}</span>
		</div>
	{/if}
</div>

<style>
	.MemoryMeter {
		display: flex;
		flex-direction: column;
		gap: 0.75em;
	}

	.label {
		display: flex;
		justify-content: space-between;
		gap: 1em;
		margin-bottom: 0.25em;
	}

	.bar {
		display: flex;
		height: 0.75em;
		border-radius: 0.375em;
		background-color: var(--bg-strong);
		overflow: hidden;
	}

	.segment.model {
		background-color: hsl(from var(--fg-accent) calc(h + var(--index) * 67) 55 62);
	}

	.segment.other {
		background-color: hsl(0 0 50);
	}

	.legend {
		display: flex;
		flex-wrap: wrap;
		gap: 1em;
		font-size: 0.85em;
	}

	.item {
		display: inline-flex;
		align-items: center;
		gap: 0.4em;
	}

	.swatch {
		display: inline-block;
		width: 0.75em;
		height: 0.75em;
		border-radius: 0.2em;
	}
</style>
