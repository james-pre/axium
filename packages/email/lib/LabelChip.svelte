<script lang="ts">
	import { decodeColor } from '@axium/core/color';
	import type { Label } from '@axium/email/common';

	const { label }: { label: Label } = $props();
</script>

<span class="LabelChip" style="--color:{decodeColor(label.color)}">{label.name}</span>

<style>
	.LabelChip {
		flex-shrink: 0;
		max-width: 10em;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		padding: 0.1em 0.6em;
		border-radius: 1em;
		font-size: 0.8em;
		font-weight: normal;
		border: 1px solid var(--color);
		background-color: color-mix(in srgb, var(--color) 25%, transparent);
	}
</style>
