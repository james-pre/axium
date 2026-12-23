<script lang="ts">
	import type { Chat } from '@axium/ai/client/chat';
	import * as ai from '@axium/ai/common';
	import Icon from '@axium/mobile/components/Icon';
	import Overlay from '@axium/mobile/components/Overlay';
	import ProgressBar from '@axium/mobile/components/ProgressBar';
	import chevronDown from '@axium/mobile/icons/chevron-down';
	import chevronUp from '@axium/mobile/icons/chevron-up';
	import { errorMessage } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { onDestroy } from 'svelte';
	import { closeOnBack } from './screens.svelte';
	import { store } from './store.svelte';

	const {
		chat,
		initial,
		compactable,
		onclose,
		...rest
	}: {
		chat: Chat;
		/** What is known before the parts are counted */
		initial: ai.ContextUsage;
		compactable: boolean;
		onclose(): void;
		[key: string]: unknown;
	} = $props();

	const isAdmin = !!store.setup?.isAdmin;

	let usage = $state(initial),
		counting = $state(true),
		error = $state<string | null>(null),
		focus = $state(''),
		showPrompt = $state(false);

	const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });
	const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 1 });

	const { used, limit, reserve, parts } = $derived(usage);
	const scale = $derived(limit ?? used ?? 1);
	const modelName = $derived(store.setup?.models.models.find(model => model.id == usage.model)?.name ?? usage.model);

	chat.context({ parts: true, prompt: isAdmin })
		.then(counted => (usage = counted))
		.catch(thrown => (error = errorMessage(thrown)))
		.finally(() => (counting = false));

	onDestroy(closeOnBack(() => onclose()));
</script>

{#snippet part(label: string, tokens: number)}
	<gridLayout columns="*, auto" rows="auto, auto" class="part">
		<label row="0" col="0" text={label} />
		<label row="0" col="1" class="subtle" text={compact.format(tokens)} />
		<ProgressBar row="1" colSpan="2" value={tokens / scale} marginTop={4} />
	</gridLayout>
{/snippet}

<Overlay title={text('ai.context.title')} {onclose} {...rest}>
	<scrollView>
		<stackLayout class="content">
			{#if used !== undefined}
				<label class="amount" text={limit ? `${compact.format(used)} / ${compact.format(limit)}` : compact.format(used)} />
				{#if limit}
					<label class="subtle" text={percent.format(used / limit)} />
					<ProgressBar value={used / limit} marginTop={12} />
				{/if}
				{#if limit && reserve}
					<label class="subtle note" text={text('ai.context.threshold', { tokens: compact.format(limit - reserve) })} textWrap />
				{/if}
			{/if}

			{#if error}
				<label class="error note" text={error} textWrap />
			{:else if counting}
				<label class="subtle note" text={text('ai.context.counting')} />
			{:else if parts}
				<stackLayout class="parts">
					{#each ai.contextParts as name (name)}
						{const tokens = $derived(parts[name])}
						{#if tokens}{@render part(text(`ai.context.part.${name}`), tokens)}{/if}
					{/each}
					{#if reserve}{@render part(text('ai.context.reserve'), reserve)}{/if}
				</stackLayout>
			{:else if !usage.counted}
				<label class="subtle note" text={text('ai.context.not_loaded', { model: modelName })} textWrap />
			{/if}

			<label class="heading compact-heading" text={text('ai.compact.action')} />
			<label class="subtle" text={text('ai.compact.description')} textWrap />
			<textField bind:text={focus} hint={text('ai.compact.focus')} maxLength={2000} isEnabled={compactable} marginTop={12} />
			<button
				class="secondary"
				text={text(compactable ? 'ai.compact.action' : 'ai.compact.nothing')}
				isEnabled={compactable}
				opacity={compactable ? 1 : 0.5}
				marginTop={12}
				ontap={() => {
					onclose();
					void chat.compact(focus.trim());
				}}
			/>

			{#if usage.prompt}
				<gridLayout columns="*, auto" class="prompt-bar" ontap={() => (showPrompt = !showPrompt)}>
					<label col="0" text={text('ai.context.system_prompt')} />
					<Icon col="1" icon={showPrompt ? chevronUp : chevronDown} size={14} verticalAlignment="middle" />
				</gridLayout>
				{#if showPrompt}
					<label class="prompt" text={usage.prompt} textWrap />
				{/if}
			{/if}
		</stackLayout>
	</scrollView>
</Overlay>

<style>
	.content {
		padding: 8 20 32 20;
	}

	.amount {
		font-size: 24;
		color: var(--fg-strong);
	}

	.note {
		margin-top: 8;
	}

	.parts {
		margin-top: 8;
	}

	.part {
		margin-top: 12;
	}

	.compact-heading {
		margin: 28 0 8 0;
	}

	.prompt-bar {
		margin-top: 20;
		padding: 12 0;
	}

	.prompt {
		padding: 12;
		border-radius: 8;
		background-color: var(--bg-menu);
		font-family: monospace;
		font-size: 12;
	}
</style>
