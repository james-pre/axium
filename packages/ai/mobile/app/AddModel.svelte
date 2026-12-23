<script lang="ts">
	import { modelIdError, preferredQuant, suggestModelNames } from '@axium/ai/client/models';
	import type * as ai from '@axium/ai/common';
	import { fetchAPI } from '@axium/client/requests';
	import Field from '@axium/mobile/components/Field';
	import Icon from '@axium/mobile/components/Icon';
	import Overlay from '@axium/mobile/components/Overlay';
	import circleCheck from '@axium/mobile/icons/circle-check';
	import circle from '@axium/mobile/icons/regular/circle';
	import { attempt, focusField, toast } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { Utils } from '@nativescript/core';
	import { onDestroy } from 'svelte';
	import { bytes } from 'utilium/format';
	import { closeOnBack } from './screens.svelte';
	import { loadModels } from './store.svelte';

	const {
		models,
		onclose,
		...rest
	}: {
		models: ai.Model[];
		onclose(): void;
		[key: string]: unknown;
	} = $props();

	let query = $state(''),
		results = $state.raw<ai.HubRepo[] | null>(null),
		details = $state.raw<ai.HubDetails | null>(null),
		/** Whether a search or repository is loading */
		loading = $state(false),
		quant = $state<string>(),
		id = $state(''),
		name = $state(''),
		saving = $state(false);

	const idError = $derived(modelIdError(id, models));
	const canDownload = $derived(!!quant && !!id && !idError && !saving);

	async function busy(action: () => Promise<void>): Promise<void> {
		loading = true;
		await attempt(action);
		loading = false;
	}

	async function search(): Promise<void> {
		if (!query.trim()) return;
		Utils.dismissSoftInput();
		await busy(async () => {
			results = await fetchAPI('GET', 'ai/hub', { search: query.trim() });
		});
	}

	async function select(repo: string): Promise<void> {
		if (loading) return;
		await busy(async () => {
			const selected = await fetchAPI('GET', 'ai/hub/details', { repo });
			quant = preferredQuant(selected);
			({ id, name } = suggestModelNames(selected, quant, models));
			details = selected;
		});
	}

	async function add(): Promise<void> {
		if (!details || !quant || !canDownload) return;
		saving = true;
		try {
			const added = { id, name: name.trim() || id, repo: details.repo, quant };
			await fetchAPI('PUT', 'ai/models', added);
			toast(text('ai.add.started', { name: added.name }));
			await loadModels();
			onclose();
		} finally {
			saving = false;
		}
	}

	function close(): void {
		if (details) details = null;
		else onclose();
	}

	function statistics({ downloads, likes, modified }: ai.HubRepo): string {
		const counts = text('ai.mobile.repo_statistics', { downloads: downloads.toLocaleString(), likes: likes.toLocaleString() });
		return modified ? `${counts}   ${modified.toLocaleString(undefined, { dateStyle: 'medium' })}` : counts;
	}

	onDestroy(closeOnBack(close));
</script>

<Overlay title={details?.repo ?? text('ai.add.title')} onclose={close} {...rest}>
	{#snippet actions()}
		{#if details?.quants.length}
			<button
				class="download"
				text={text('ai.add.download')}
				isEnabled={canDownload}
				opacity={canDownload ? 1 : 0.5}
				verticalAlignment="middle"
				ontap={() => attempt(add)}
			/>
		{/if}
	{/snippet}

	{#if details}
		<scrollView>
			<stackLayout class="content">
				{#if !details.quants.length}
					<label class="subtle list-message" text={text('ai.add.no_quants')} textWrap />
				{:else}
					<Field bind:value={name} label={text('ai.add.name')} maxLength={100} />
					<Field bind:value={id} label={text('ai.add.id')} maxLength={64} autocapitalizationType="none" />
					{#if idError}
						<label class="error" text={idError} textWrap fontSize={14} marginBottom={8} />
					{/if}

					<label class="subtle" text={text('ai.add.pick_quant')} margin="8 0 4 0" />
					{#each details.quants as option (option.tag)}
						<gridLayout columns="auto, *, auto" class="quant" ontap={() => (quant = option.tag)}>
							<Icon
								col="0"
								icon={quant == option.tag ? circleCheck : circle}
								size={18}
								class={quant == option.tag ? 'accent' : 'subtle'}
								verticalAlignment="middle"
								marginRight={14}
							/>
							<stackLayout col="1">
								<label text={option.tag} />
								<label class={option.fit == 'none' ? 'error fit' : 'subtle fit'} text={text(`ai.fit.${option.fit}`)} />
							</stackLayout>
							<label col="2" class="subtle" text={bytes(option.size)} verticalAlignment="middle" />
						</gridLayout>
					{/each}
				{/if}
			</stackLayout>
		</scrollView>
	{:else}
		<gridLayout rows="auto, *">
			<textField
				row="0"
				bind:text={query}
				hint={text('ai.add.search')}
				autocorrect={false}
				autocapitalizationType="none"
				returnKeyType="search"
				onreturnPress={search}
				onloaded={focusField}
				margin="4 16 8 16"
			/>
			<scrollView row="1">
				<stackLayout>
					{#each results ?? [] as result (result.id)}
						<stackLayout class="result" opacity={loading ? 0.5 : 1} ontap={() => select(result.id)}>
							<label text={result.id} textWrap />
							<label class="subtle" text={statistics(result)} fontSize={13} />
						</stackLayout>
					{/each}
				</stackLayout>
			</scrollView>
			{#if loading}
				<activityIndicator row="1" busy verticalAlignment="top" marginTop={32} />
			{:else if results && !results.length}
				<label row="1" class="subtle list-message" text={text('ai.add.no_results')} verticalAlignment="top" />
			{/if}
		</gridLayout>
	{/if}
</Overlay>

<style>
	.content {
		padding: 8 16 32 16;
	}

	.download {
		padding: 8 16;
		margin: 0 8;
	}

	.quant {
		padding: 10 4;
	}

	.fit {
		font-size: 13;
	}

	.result {
		padding: 10 20;
	}
</style>
