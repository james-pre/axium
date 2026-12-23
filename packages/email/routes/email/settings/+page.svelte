<script lang="ts">
	import { text } from '@axium/client';
	import { ColorPicker, Icon } from '@axium/client/components';
	import { confirm } from '@axium/client/dialogs';
	import { toast } from '@axium/client/toast';
	import { builtinColors, encodeColor } from '@axium/core/color';
	import type { EmailSettings, Filter, Label } from '@axium/email/common';
	import { emptyDocument, toPlainText, type RichTextDocument } from '@axium/rich-text';
	import { RichText } from '@axium/rich-text/components';
	import { getContext } from 'svelte';
	import { emailApp, type EmailApp } from '../context.js';
	import FilterDialog from './FilterDialog.svelte';

	const app = getContext<EmailApp>(emailApp);
	const { settings } = $derived(app);

	let signature = $state.raw(app.settings.signature ?? emptyDocument());
	let newLabel = $state('');
	let editedFilter = $state.raw<Filter | 'new'>();

	async function update(changes: Partial<EmailSettings>) {
		try {
			await app.updateSettings(changes);
		} catch (error) {
			void toast('error', error);
		}
	}

	function saveSignature(content: RichTextDocument) {
		void update({ signature: toPlainText(content).trim() ? content : null });
	}

	async function addLabel(event: SubmitEvent) {
		event.preventDefault();
		const name = newLabel.trim();
		if (!name) return;
		const color = encodeColor(builtinColors[settings.labels.length % builtinColors.length], true);
		await update({ labels: [...settings.labels, { id: crypto.randomUUID(), name, color }] });
		newLabel = '';
	}

	function changeLabel(id: string, changes: Partial<Label>) {
		return update({ labels: settings.labels.map(label => (label.id == id ? { ...label, ...changes } : label)) });
	}

	async function removeLabel({ id, name }: Label) {
		const message = text('email.settings.label_delete_confirm', { name });
		if (!(await confirm(message, { danger: true, confirmText: text('generic.delete') }))) return;
		await update({
			labels: settings.labels.filter(label => label.id != id),
			filters: settings.filters.map(filter => ({ ...filter, labels: filter.labels.filter(label => label != id) })),
		});
	}

	async function saveFilter(filter: Filter) {
		const exists = settings.filters.some(({ id }) => id == filter.id);
		const filters = exists ? settings.filters.map(other => (other.id == filter.id ? filter : other)) : [...settings.filters, filter];
		await app.updateSettings({ filters });
	}

	function describe(filter: Filter): string {
		const conditions = (['from', 'to', 'subject', 'words'] as const).flatMap(condition => {
			const value = filter[condition];
			return value ? `${text(`email.settings.filter_${condition}`)}: ${value}` : [];
		});
		if (filter.hasAttachment) conditions.push(text('email.settings.filter_attachment'));
		return conditions.join(', ');
	}

	function describeActions(filter: Filter): string {
		const actions = (['read', 'starred', 'trusted'] as const).flatMap(flag =>
			filter[flag] ? text(`email.settings.filter_${flag}`) : []
		);
		if (filter.folder) actions.unshift(text('email.settings.filter_moved', { folder: text(`email.${filter.folder}`) }));
		for (const label of settings.labels) {
			if (filter.labels.includes(label.id)) actions.push(text('email.settings.filter_label', { name: label.name }));
		}
		return actions.join(', ');
	}
</script>

<svelte:head>
	<title>{text('email.settings.$title')} — {text('app_name.email')}</title>
</svelte:head>

<div id="email-main">
	<div class="bar">
		<button type="button" class="reset mobile-only" title={text('email.folders')} onclick={() => app.toggleSidebar()}>
			<Icon i="bars" />
		</button>
		<span class="label">{text('email.settings.$title')}</span>
	</div>

	<div class="email-settings">
		<section>
			<h3>{text('email.settings.signature')}</h3>
			<p class="subtle">{text('email.settings.signature_help')}</p>
			<div class="editor">
				<RichText preset="email" bind:content={signature} onchange={saveSignature} />
			</div>
		</section>

		<section>
			<h3>{text('email.labels')}</h3>
			{#each settings.labels as label (label.id)}
				<div class="entry">
					<ColorPicker
						defaultValue={label.color}
						bind:value={() => label.color, color => void (color && changeLabel(label.id, { color }))}
					/>
					<input
						type="text"
						maxlength="50"
						aria-label={text('email.settings.label_name')}
						value={label.name}
						onchange={event => {
							const name = event.currentTarget.value.trim();
							if (name) void changeLabel(label.id, { name });
							else event.currentTarget.value = label.name;
						}}
					/>
					<button type="button" class="reset end" title={text('generic.delete')} onclick={() => removeLabel(label)}>
						<Icon i="trash" --size="16px" />
					</button>
				</div>
			{/each}
			<form class="entry" onsubmit={addLabel}>
				<input type="text" maxlength="50" bind:value={newLabel} placeholder={text('email.settings.label_name')} />
				<button type="submit" disabled={!newLabel.trim()}>{text('email.settings.label_add')}</button>
			</form>
		</section>

		<section>
			<h3>{text('email.settings.filters')}</h3>
			<p class="subtle">{text('email.settings.filters_help')}</p>
			{#each settings.filters as filter (filter.id)}
				<div class="entry">
					<div class="filter">
						<span>{describe(filter)}</span>
						<span class="subtle">{describeActions(filter)}</span>
					</div>
					<button
						type="button"
						class="reset end"
						title={text('email.settings.filter_edit')}
						onclick={() => (editedFilter = filter)}
					>
						<Icon i="pencil" --size="16px" />
					</button>
					<button
						type="button"
						class="reset"
						title={text('generic.delete')}
						onclick={() => update({ filters: settings.filters.filter(({ id }) => id != filter.id) })}
					>
						<Icon i="trash" --size="16px" />
					</button>
				</div>
			{/each}
			<button type="button" onclick={() => (editedFilter = 'new')}>{text('email.settings.filter_add')}</button>
		</section>

		{#if settings.trustedSenders.length}
			<section>
				<h3>{text('email.settings.trusted')}</h3>
				<p class="subtle">{text('email.settings.trusted_help')}</p>
				{#each settings.trustedSenders as address (address)}
					<div class="entry">
						<span>{address}</span>
						<button
							type="button"
							class="reset end"
							title={text('generic.delete')}
							onclick={() => update({ trustedSenders: settings.trustedSenders.filter(other => other != address) })}
						>
							<Icon i="trash" --size="16px" />
						</button>
					</div>
				{/each}
			</section>
		{/if}
	</div>
</div>

{#if editedFilter}
	<FilterDialog
		filter={editedFilter == 'new' ? undefined : editedFilter}
		labels={settings.labels}
		onsave={saveFilter}
		onclose={() => (editedFilter = undefined)}
	/>
{/if}

<style>
	.email-settings {
		flex: 1;
		overflow-y: auto;
		padding: 0 1em 2em;
	}

	section {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.75em;
		max-width: 44em;
		margin-bottom: 2.5em;
	}

	h3,
	p {
		margin: 0;
	}

	.editor {
		width: 100%;
		min-height: 6em;
		padding: 0.75em 1em;
		border: var(--border-accent);
		border-radius: 0.5em;
		background-color: var(--bg-normal);
	}

	.entry {
		display: flex;
		align-items: center;
		gap: 0.75em;
		width: 100%;

		button.reset {
			display: inline-flex;
			flex-shrink: 0;
		}

		.end {
			margin-left: auto;
		}

		> input {
			flex: 1;
		}
	}

	.filter {
		display: flex;
		flex-direction: column;
		gap: 0.1em;
		min-width: 0;
		overflow-wrap: anywhere;
	}
</style>
