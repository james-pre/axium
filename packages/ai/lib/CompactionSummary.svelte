<script lang="ts">
	import type * as ai from '@axium/ai/common';
	import { text } from '@axium/client';
	import { Icon, ProgressBar } from '@axium/client/components';
	import { markdown } from './markdown.js';
	import { sandboxLinks } from './sandbox.js';

	const {
		message,
		onretry,
	}: {
		message: ai.Message;
		/** Compacts the conversation again after a failed attempt */
		onretry?(): void;
	} = $props();

	const formatter = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });

	const freed = $derived.by(() => {
		const { before, after } = message.compaction ?? {};
		return before !== undefined && after !== undefined && before > after ? before - after : undefined;
	});
</script>

<div class="summary">
	{#if message.status == 'pending'}
		<div class="line subtle icon-text">
			<Icon i="compress" --size="12px" />
			<span>{text('ai.compact.running')}</span>
		</div>
		<ProgressBar />
	{:else if message.status == 'done'}
		<details>
			<summary class="line subtle">
				<span class="icon-text">
					<Icon i="compress" --size="12px" />
					<span>{text(message.compaction?.automatic ? 'ai.compact.automatic' : 'ai.compact.done')}</span>
				</span>
				{#if freed}<span class="freed">{text('ai.compact.freed', { tokens: formatter.format(freed) })}</span>{/if}
			</summary>
			{#if message.compaction?.instructions}
				<p class="instructions subtle">{message.compaction.instructions}</p>
			{/if}
			<div
				class="markdown"
				data-sveltekit-reload
				{@attach markdown(message.content, { resolve: sandboxLinks(message.conversationId) })}
			></div>
		</details>
	{:else}
		<div class="line icon-text">
			{#if message.status == 'error'}
				<span class="error">{text('ai.compact.failed', { error: message.error ?? '' })}</span>
			{:else}
				<span class="subtle">{text('ai.compact.stopped')}</span>
			{/if}
			{#if onretry}
				<button class="icon-text" onclick={onretry}>
					<Icon i="arrow-rotate-right" --size="14px" />
					<span>{text('ai.compact.retry')}</span>
				</button>
			{/if}
		</div>
	{/if}
</div>

<style>
	.summary {
		display: flex;
		flex-direction: column;
		gap: 0.5em;
		padding-block: 0.5em;
		border-block: 1px dashed var(--bg-strong);
	}

	.line {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: center;
		gap: 0.5em 1em;
		font-size: 0.85em;
	}

	summary {
		cursor: pointer;
		list-style: none;

		&::-webkit-details-marker {
			display: none;
		}
	}

	.freed {
		font-variant-numeric: tabular-nums;
	}

	details[open] summary {
		margin-bottom: 0.75em;
	}

	.instructions {
		margin-top: 0;
		font-size: 0.85em;
		font-style: italic;
	}

	.markdown {
		overflow-wrap: anywhere;
		font-size: 0.9em;

		:global(> :first-child) {
			margin-top: 0;
		}

		:global(> :last-child) {
			margin-bottom: 0;
		}

		:global(pre) {
			padding: 0.75em 1em;
			border-radius: 0.5em;
			background-color: var(--bg-alt);
			overflow-x: auto;
		}
	}

	.error {
		color: var(--fg-error);
	}
</style>
