<script lang="ts">
	import { sortTimers, timeLeft } from '@axium/ai/client/timers';
	import Icon from '@axium/mobile/components/Icon';
	import IconButton from '@axium/mobile/components/IconButton';
	import stopwatch from '@axium/mobile/icons/stopwatch';
	import xmark from '@axium/mobile/icons/xmark';
	import { text } from '@james-pre/locales';
	import timers, { running } from './timers.svelte';

	const props: Record<string, unknown> = $props();

	/** How often the time left is updated */
	const tick = Temporal.Duration.from({ seconds: 1 });

	let now = $state.raw(Temporal.Now.instant());

	$effect(() => {
		if (!running.size) return;
		now = Temporal.Now.instant();
		const interval = setInterval(() => (now = Temporal.Now.instant()), tick.total('milliseconds'));
		return () => clearInterval(interval);
	});

	const sorted = $derived(sortTimers(running.values()));
</script>

{#if sorted.length}
	<stackLayout class="timers" {...props}>
		{#each sorted as timer (timer.id)}
			<gridLayout columns="auto, *, auto, auto">
				<Icon col="0" icon={stopwatch} size={16} verticalAlignment="middle" marginRight={12} />
				<label col="1" text={timer.label ?? text('ai.timer.title')} maxLines={1} verticalAlignment="middle" />
				<label col="2" class="remaining" text={timeLeft(timer, now)} verticalAlignment="middle" />
				<IconButton col="3" icon={xmark} size={14} label={text('ai.timer.cancel')} ontap={() => timers.cancel(timer.id)} />
			</gridLayout>
		{/each}
	</stackLayout>
{/if}

<style>
	.timers {
		margin: 8 16;
		padding: 4 4 4 16;
		border-radius: 12;
		background-color: var(--bg-alt);
	}

	.remaining {
		margin-left: 12;
		color: var(--fg-strong);
	}
</style>
