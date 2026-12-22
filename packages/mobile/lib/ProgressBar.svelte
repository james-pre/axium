<script lang="ts">
	const {
		value,
		...rest
	}: {
		/** From 0 to 1. Without a finite number, the bar shows activity instead. */
		value?: number | null;
		[key: string]: unknown;
	} = $props();
</script>

<linearProgress {...rest} class="ProgressBar" value={typeof value == 'number' && Number.isFinite(value) ? value : null} />

<style>
	.ProgressBar {
		color: var(--fg-accent);
		background-color: var(--bg-strong);
	}
</style>
