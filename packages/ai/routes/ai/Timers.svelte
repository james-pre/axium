<script lang="ts">
	import type * as ai from '@axium/ai/common';
	import { text } from '@axium/client';
	import { Icon } from '@axium/client/components';
	import { toast } from '@axium/client/toast';
	import { sortTimers, timeLeft } from '@axium/ai/client/timers';
	import timers, { running } from './timers.svelte.ts';

	const dialogId = 'ai-timers';

	let dialog = $state<HTMLDialogElement>();

	/** How often the time left is updated */
	const tick = Temporal.Duration.from({ seconds: 1 });

	let now = $state.raw(Temporal.Now.instant());

	$effect(() => {
		if (!running.size) return;
		const interval = setInterval(() => (now = Temporal.Now.instant()), tick.total('milliseconds'));
		return () => clearInterval(interval);
	});

	const sorted = $derived(sortTimers(running.values()));

	$effect(() => {
		if (!sorted.length) dialog?.close();
	});
</script>

{#snippet details(timer: ai.Timer)}
	<Icon i="stopwatch" />
	<span class="label">{timer.label ?? text('ai.timer.title')}</span>
	<span class="remaining">{timeLeft(timer, now)}</span>
{/snippet}

{#snippet cancel(timer: ai.Timer)}
	<button
		class="reset"
		title={text('ai.timer.cancel')}
		aria-label={text('ai.timer.cancel')}
		onclick={() => timers.cancel(timer.id).catch(error => toast('error', error))}
	>
		<Icon i="xmark" />
	</button>
{/snippet}

{#if sorted.length == 1}
	<div class="timer">
		{@render details(sorted[0])}
		{@render cancel(sorted[0])}
	</div>
{:else if sorted.length > 1}
	<button class="timer reset many" command="show-modal" commandfor={dialogId}>
		<Icon i="stopwatch" />
		<span class="label">{text('ai.timer.count', { count: sorted.length })}</span>
		<span class="remaining">{timeLeft(sorted[0], now)}</span>
		<Icon i="chevron-right" />
	</button>
{/if}

<dialog id={dialogId} bind:this={dialog}>
	<h3>{text('ai.timer.list')}</h3>
	<div class="list">
		{#each sorted as timer (timer.id)}
			<div class="timer">
				{@render details(timer)}
				{@render cancel(timer)}
			</div>
		{/each}
	</div>
	<button command="close" commandfor={dialogId}>{text('generic.done')}</button>
</dialog>

<style>
	.timer {
		display: flex;
		align-items: center;
		gap: 0.5em;
		background-color: var(--bg-alt);

		.label {
			flex: 1;
			overflow: hidden;
			text-overflow: ellipsis;
			white-space: nowrap;
			text-align: start;
		}

		.remaining {
			font-variant-numeric: tabular-nums;
		}
	}

	.many {
		border: var(--border-accent);
		cursor: pointer;
	}

	dialog {
		width: 24em;

		h3 {
			margin-top: 0;
		}

		.list {
			display: flex;
			flex-direction: column;
			gap: 0.25em;
			max-height: 60vh;
			margin-bottom: 1em;
			overflow-y: auto;

			.timer {
				padding: 0.5em 1em;
				border-radius: 1.5em;
			}
		}
	}
</style>
