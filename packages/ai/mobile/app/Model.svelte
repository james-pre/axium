<script lang="ts">
	import { defaultReasoningChoices, reasoningSummary, rolesServedBy } from '@axium/ai/client/models';
	import * as ai from '@axium/ai/common';
	import { fetchAPI } from '@axium/client/requests';
	import Field from '@axium/mobile/components/Field';
	import IconButton from '@axium/mobile/components/IconButton';
	import Overlay from '@axium/mobile/components/Overlay';
	import Select from '@axium/mobile/components/Select';
	import ZodForm from '@axium/mobile/components/ZodForm';
	import ellipsis from '@axium/mobile/icons/ellipsis-vertical';
	import { attempt, showMenu, toast } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { Utils } from '@nativescript/core';
	import { onDestroy } from 'svelte';
	import { bytes } from 'utilium/format';
	import { modelActions } from './modelActions';
	import ModelStatus from './ModelStatus.svelte';
	import { closeOnBack } from './screens.svelte';
	import { loadModels, store } from './store.svelte';

	const { id, onclose, ...rest }: { id: string; onclose(): void; [key: string]: unknown } = $props();

	const all = $derived(store.setup?.models.models ?? []);
	const model = $derived(all.find(model => model.id == id));
	const isAdmin = $derived(!!store.setup?.isAdmin);

	let name = $state(model?.name ?? ''),
		reasoning = $state(model?.reasoning ?? ''),
		systemPrompt = $state(model?.systemPrompt ?? ''),
		options = $state<ai.ModelOptions>({ ...model?.options }),
		saving = $state(false);

	async function save(): Promise<void> {
		saving = true;
		try {
			const update: ai.ModelUpdate = {
				name: name.trim() || model!.name,
				reasoning: reasoning || null,
				systemPrompt: systemPrompt.trim() || null,
				options: $state.snapshot(options),
			};
			await fetchAPI('PATCH', 'ai/models/:id', update, id);
			toast(text('ai.model_saved'));
			await loadModels();
		} finally {
			saving = false;
		}
	}

	function memoryText(use?: ai.MemoryUse): string {
		if (!use) return text('ai.unknown');
		return text('ai.ram.split', { device: bytes(use.device), host: bytes(use.host) });
	}

	function modalities(names?: ai.Modality[]): string {
		return names?.map(name => text(`ai.modality.${name}`)).join(', ') ?? text('ai.unknown');
	}

	function lines(...parts: (string | false | undefined)[]): string {
		return parts.filter(Boolean).join('\n');
	}

	const details = $derived.by(() => {
		if (!model) return [];
		const { levels, fallback } = reasoningSummary(model);
		const roles = rolesServedBy(id, all, store.setup!.models.roles).map(role => text(`ai.role.name.${role}`));
		const loadedContext = model.memory?.context;
		return [
			[text('ai.detail.size'), bytes(model.size)],
			[text('ai.detail.added'), model.created.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })],
			[
				text('ai.detail.context'),
				lines(
					model.contextLength ? text('ai.tokens', { count: model.contextLength.toLocaleString() }) : text('ai.unknown'),
					!!loadedContext && text('ai.detail.context_loaded', { count: loadedContext.toLocaleString() })
				),
			],
			[text('ai.detail.inputs'), modalities(model.inputs)],
			[text('ai.detail.outputs'), modalities(model.outputs)],
			[text('ai.detail.roles'), roles.join(', ') || text('ai.role.none')],
			[text('ai.reasoning'), lines(levels, fallback)],
			[text('ai.detail.memory_minimum'), memoryText(model.memory?.minimum)],
			...(model.memory?.current ? [[text('ai.detail.memory_current'), memoryText(model.memory.current)]] : []),
		];
	});

	onDestroy(closeOnBack(() => onclose()));
</script>

<Overlay title={model?.name ?? ''} {onclose} {...rest}>
	{#snippet actions()}
		{#if model && isAdmin}
			<IconButton icon={ellipsis} label={text('mobile.more')} ontap={() => showMenu(...modelActions(model, onclose))} />
		{/if}
	{/snippet}

	{#if !model}
		<label class="subtle list-message" text={text('ai.model_removed')} verticalAlignment="top" />
	{:else}
		<scrollView>
			<stackLayout class="content">
				<label class="subtle" text={model.id} />
				<label
					class="source"
					text={model.source}
					textWrap
					ontap={() => Utils.openUrl('https://huggingface.co/' + model.source.split(':')[0])}
				/>
				<ModelStatus {model} margin="12 0" />

				{#each details as [label, value] (label)}
					<gridLayout columns="2*, 3*" class="detail">
						<label col="0" class="subtle" text={label} textWrap />
						<label col="1" class="value" text={value} textWrap />
					</gridLayout>
				{/each}

				{#if isAdmin}
					<label class="heading section" text={text('ai.settings')} />
					<Field bind:value={name} label={text('ai.add.name')} maxLength={100} />
					<label class="subtle field-label" text={text('ai.detail.default_reasoning')} />
					<Select
						title={text('ai.detail.default_reasoning')}
						options={defaultReasoningChoices(model)}
						value={reasoning}
						onchange={value => (reasoning = value)}
					/>
					<label class="subtle field-label" text={text('ai.detail.system_prompt')} />
					<textView bind:text={systemPrompt} hint={text('ai.detail.system_prompt_default')} maxLength={20000} />

					<label class="heading section" text={text('ai.detail.loading')} />
					<label class="subtle" text={text('ai.detail.loading_note')} textWrap marginBottom={8} />
					<ZodForm schema={ai.ModelOptions} bind:rootValue={options} updateValue={() => {}} />

					<button
						text={text('ai.save')}
						isEnabled={!saving}
						opacity={saving ? 0.5 : 1}
						marginTop={20}
						ontap={() => attempt(save)}
					/>
				{:else}
					<label class="heading section" text={text('ai.detail.system_prompt')} />
					<label text={model.systemPrompt ?? text('ai.detail.system_prompt_default')} textWrap />
				{/if}
			</stackLayout>
		</scrollView>
	{/if}
</Overlay>

<style>
	.content {
		padding: 0 20 32 20;
	}

	.source {
		margin-top: 4;
		font-size: 14;
		color: var(--fg-strong);
	}

	.detail {
		padding: 6 0;
	}

	.value {
		font-size: 14;
	}

	.section {
		margin: 24 0 8 0;
	}

	.field-label {
		margin: 12 0 6 0;
	}
</style>
