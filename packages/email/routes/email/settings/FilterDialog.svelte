<script lang="ts">
	import { text } from '@axium/client';
	import { FormDialog, Icon } from '@axium/client/components';
	import { filterConditions, filterFlags, newFilter, parseFilter } from '@axium/email/client';
	import type { Filter, Label } from '@axium/email/common';

	const {
		filter,
		labels,
		onsave,
		onclose,
	}: {
		/** Not set for a new filter */
		filter?: Filter;
		labels: Label[];
		onsave(filter: Filter): Promise<unknown>;
		onclose(): unknown;
	} = $props();

	const id = $props.id();

	let dialog = $state<HTMLDialogElement>();
	let draft = $state<Filter>(filter ? structuredClone(filter) : newFilter());

	$effect(() => dialog?.showModal());

	async function submit() {
		await onsave(parseFilter($state.snapshot(draft)));
	}
</script>

{#snippet checkbox(name: string, label: string, checked: boolean, onchange: (checked: boolean) => unknown)}
	<div class="option">
		<input id="{id}-{name}" type="checkbox" {checked} onchange={event => onchange(event.currentTarget.checked)} />
		<label for="{id}-{name}" class="checkbox">
			{#if checked}<Icon i="check" --size="1.3em" />{/if}
		</label>
		<label for="{id}-{name}">{label}</label>
	</div>
{/snippet}

<FormDialog bind:dialog {submit} submitText={text('email.settings.save')} cancel={onclose}>
	<strong>{text('email.settings.filter_conditions')}</strong>
	{#each filterConditions as condition}
		<div>
			<label for="{id}-{condition}">{text(`email.settings.filter_${condition}`)}</label>
			<input id="{id}-{condition}" type="text" maxlength="255" bind:value={draft[condition]} />
		</div>
	{/each}
	{@render checkbox(
		'attachment',
		text('email.settings.filter_attachment'),
		!!draft.hasAttachment,
		checked => (draft.hasAttachment = checked || undefined)
	)}

	<strong>{text('email.settings.filter_actions')}</strong>
	<div>
		<label for="{id}-folder">{text('email.settings.filter_folder')}</label>
		<select
			id="{id}-folder"
			value={draft.folder ?? ''}
			onchange={event => (draft.folder = (event.currentTarget.value || undefined) as Filter['folder'])}
		>
			<option value="">{text('email.inbox')}</option>
			<option value="archive">{text('email.archive')}</option>
			<option value="spam">{text('email.spam')}</option>
			<option value="trash">{text('email.trash')}</option>
		</select>
	</div>
	{#each filterFlags as flag}
		{@render checkbox(flag, text(`email.settings.filter_${flag}`), draft[flag], checked => (draft[flag] = checked))}
	{/each}
	{#each labels as label (label.id)}
		{@render checkbox(
			label.id,
			text('email.settings.filter_label', { name: label.name }),
			draft.labels.includes(label.id),
			checked => (draft.labels = checked ? [...draft.labels, label.id] : draft.labels.filter(other => other != label.id))
		)}
	{/each}
</FormDialog>

<style>
	.option {
		display: flex !important;
		flex-direction: row !important;
		align-items: center;
		gap: 0.75em !important;
	}
</style>
