<script lang="ts">
	import { filterConditions, filterFlags, newFilter, parseFilter, withFilter } from '@axium/email/client';
	import type { Filter } from '@axium/email/common';
	import Field from '@axium/mobile/components/Field';
	import IconButton from '@axium/mobile/components/IconButton';
	import Overlay from '@axium/mobile/components/Overlay';
	import Select from '@axium/mobile/components/Select';
	import check from '@axium/mobile/icons/check';
	import { confirmAction } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { store, updateSettings } from './store.svelte';

	const {
		id,
		onclose,
		...rest
	}: {
		/** Not set for a new filter */
		id: string | null;
		onclose(): void;
		[key: string]: unknown;
	} = $props();

	const initial = store.settings.filters.find(filter => filter.id == id) ?? newFilter();

	let draft = $state<Filter>(structuredClone(initial));

	const folders: { value: Filter['folder']; label: string }[] = [
		{ value: undefined, label: text('email.inbox') },
		{ value: 'archive', label: text('email.archive') },
		{ value: 'spam', label: text('email.spam') },
		{ value: 'trash', label: text('email.trash') },
	];

	async function save(): Promise<void> {
		await updateSettings({ filters: withFilter(store.settings.filters, parseFilter($state.snapshot(draft))) });
		onclose();
	}

	async function close(): Promise<void> {
		const isChanged = JSON.stringify(draft) != JSON.stringify(initial);
		if (isChanged && !(await confirmAction(text('mobile.discard_edits'), text('mobile.discard')))) return;
		onclose();
	}
</script>

{#snippet toggle(label: string, checked: boolean, onchange: (checked: boolean) => void)}
	<gridLayout columns="*, auto" class="toggle">
		<label col="0" text={label} textWrap verticalAlignment="middle" />
		<switch col="1" {checked} oncheckedChange={event => event.value != checked && onchange(!!event.value)} />
	</gridLayout>
{/snippet}

<Overlay title={text(id ? 'email.settings.filter_edit' : 'email.settings.filter_add')} onclose={close} {...rest}>
	{#snippet actions()}
		<IconButton icon={check} class="accent" label={text('email.settings.save')} ontap={save} />
	{/snippet}

	<scrollView>
		<stackLayout class="FilterEditor">
			<label class="section" text={text('email.settings.filter_conditions')} textWrap />
			{#each filterConditions as condition}
				<Field label={text(`email.settings.filter_${condition}`)} bind:value={draft[condition]} autocapitalizationType="none" />
			{/each}
			{@render toggle(
				text('email.settings.filter_attachment'),
				!!draft.hasAttachment,
				checked => (draft.hasAttachment = checked || undefined)
			)}

			<label class="section" text={text('email.settings.filter_actions')} />
			<label class="subtle" text={text('email.settings.filter_folder')} marginBottom={4} />
			<Select
				title={text('email.settings.filter_folder')}
				options={folders}
				value={draft.folder}
				onchange={folder => (draft.folder = folder)}
				marginBottom={8}
			/>
			{#each filterFlags as flag}
				{@render toggle(text(`email.settings.filter_${flag}`), draft[flag], checked => (draft[flag] = checked))}
			{/each}
			{#each store.settings.labels as { id: labelId, name } (labelId)}
				{@render toggle(
					text('email.settings.filter_label', { name }),
					draft.labels.includes(labelId),
					checked => (draft.labels = checked ? [...draft.labels, labelId] : draft.labels.filter(other => other != labelId))
				)}
			{/each}
		</stackLayout>
	</scrollView>
</Overlay>

<style>
	.FilterEditor {
		padding: 0 20 32 20;
	}

	.section {
		margin: 12 0 8 0;
		font-weight: bold;
		color: var(--fg-strong);
	}

	.toggle {
		padding: 8 0;
	}
</style>
