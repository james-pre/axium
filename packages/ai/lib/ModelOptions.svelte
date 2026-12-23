<script lang="ts">
	import { reasoningChoices, toggledReasoning } from '@axium/ai/client/models';
	import * as ai from '@axium/ai/common';
	import { withUpdates } from '@axium/ai/live';
	import { text } from '@axium/client';
	import { Icon } from '@axium/client/components';

	let {
		models,
		model = $bindable(),
		reasoning = $bindable(),
		onchange,
	}: { models: ai.Model[]; model: string; reasoning: string; onchange?(): void } = $props();

	const id = $props.id();

	const available = $derived(withUpdates(models).filter(ai.isUsable));
	const selected = $derived(available.find(option => option.id == model));
	const choices = $derived(reasoningChoices(selected, reasoning));

	function change(update: () => void) {
		update();
		onchange?.();
	}
</script>

<select class="model" value={model} title={text('ai.model')} onchange={e => change(() => (model = e.currentTarget.value))}>
	{#if !selected}
		<option value={model}>{model}</option>
	{/if}
	{#each available as option (option.id)}
		<option value={option.id}>{option.name}</option>
	{/each}
</select>

{#if choices.options.length}
	<select
		class="reasoning subtle"
		value={choices.value}
		title={text('ai.reasoning')}
		onchange={e => change(() => (reasoning = e.currentTarget.value))}
	>
		{#each choices.options as option (option.value)}
			<option value={option.value}>{option.label}</option>
		{/each}
	</select>
{:else}
	<span class="reasoning toggle subtle" title={text('ai.reasoning')}>
		<input
			id="{id}:reasoning"
			type="checkbox"
			checked={choices.enabled}
			onchange={e => change(() => (reasoning = toggledReasoning(selected, e.currentTarget.checked)))}
		/>
		<label for="{id}:reasoning" class="checkbox">
			{#if choices.enabled}<Icon i="check" --size="1.3em" />{/if}
		</label>
		<label for="{id}:reasoning" class="name">
			<Icon i="lightbulb" class="compact" />
			<span>{text('ai.reasoning')}</span>
		</label>
	</span>
{/if}

<style>
	select {
		border: none;
		background: none;
		color: inherit;
		cursor: pointer;
		min-width: 0;
		text-overflow: ellipsis;
		padding: 0;
		field-sizing: content;
	}

	.toggle {
		display: inline-flex;
		align-items: center;
		gap: 0.5em;
		flex-shrink: 0;

		label {
			cursor: pointer;
		}

		.name :global(.compact) {
			display: none;
		}
	}

	@container ai-composer (width < 28em) {
		.toggle .name {
			:global(.compact) {
				display: inline-block;
			}

			span {
				position: absolute;
				width: 1px;
				height: 1px;
				overflow: hidden;
				clip-path: inset(50%);
				white-space: nowrap;
			}
		}
	}
</style>
