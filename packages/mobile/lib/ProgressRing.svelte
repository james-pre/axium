<script lang="ts">
	const {
		value,
		size = 20,
		...rest
	}: {
		/** From 0 to 1. Without a finite number, the ring spins instead. */
		value?: number | null;
		/** The diameter, in device-independent pixels */
		size?: number;
		[key: string]: unknown;
	} = $props();
</script>

<circularProgress
	{...rest}
	class="ProgressRing"
	{size}
	width={size}
	height={size}
	value={typeof value == 'number' && Number.isFinite(value) ? value : null}
/>

<style>
	.ProgressRing {
		color: var(--fg-accent);
		background-color: var(--bg-strong);
	}
</style>
