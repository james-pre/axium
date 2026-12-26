<script lang="ts">
	import { describeActions, describeConditions, newLabel, withoutLabel } from '@axium/email/client';
	import type { Label } from '@axium/email/common';
	import ColorPicker from '@axium/mobile/components/ColorPicker';
	import Icon from '@axium/mobile/components/Icon';
	import IconButton from '@axium/mobile/components/IconButton';
	import Overlay from '@axium/mobile/components/Overlay';
	import chevronRight from '@axium/mobile/icons/chevron-right';
	import trash from '@axium/mobile/icons/trash';
	import { attempt, confirmAction, promptText } from '@axium/mobile/ui';
	import { toPlainText } from '@axium/rich-text';
	import { text } from '@james-pre/locales';
	import Accounts from './Accounts.svelte';
	import { openScreen } from './screens.svelte';
	import { store, updateSettings } from './store.svelte';

	const { onclose, ...rest }: { onclose(): void; [key: string]: unknown } = $props();

	const settings = $derived(store.settings);

	async function changeLabel(id: string, changes: Partial<Label>): Promise<void> {
		await updateSettings({ labels: settings.labels.map(label => (label.id == id ? { ...label, ...changes } : label)) });
	}

	async function rename({ id, name }: Label): Promise<void> {
		const changed = (await promptText(text('email.settings.label_name'), name))?.trim().slice(0, 50);
		if (changed && changed != name) await changeLabel(id, { name: changed });
	}

	async function addLabel(): Promise<void> {
		const name = (await promptText(text('email.settings.label_add'), '', text('email.settings.save')))?.trim().slice(0, 50);
		if (name) await updateSettings({ labels: [...settings.labels, newLabel(name, settings.labels)] });
	}

	async function removeLabel({ id, name }: Label): Promise<void> {
		if (!(await confirmAction(text('email.settings.label_delete_confirm', { name }), text('generic.delete')))) return;
		await updateSettings(withoutLabel(settings, id));
	}
</script>

<Overlay title={text('email.settings.$title')} {onclose} {...rest}>
	<scrollView>
		<stackLayout class="Settings">
			<gridLayout rows="auto, auto" columns="*, auto" class="row" ontap={() => openScreen({ kind: 'signature' })}>
				<label row="0" col="0" text={text('email.settings.signature')} />
				<label
					row="1"
					col="0"
					class="subtle"
					text={settings.signature ? toPlainText(settings.signature).trim() : text('email.mobile.signature_empty')}
					maxLines={2}
					textWrap
				/>
				<Icon rowSpan="2" col="1" icon={chevronRight} size={14} verticalAlignment="middle" marginLeft={16} />
			</gridLayout>

			<label class="heading" text={text('email.labels')} />
			{#each settings.labels as label (label.id)}
				<gridLayout columns="auto, *, auto" class="entry">
					<ColorPicker
						col="0"
						defaultValue={label.color}
						bind:value={() => label.color, color => void (color && attempt(() => changeLabel(label.id, { color })))}
						verticalAlignment="middle"
					/>
					<label col="1" class="name" text={label.name} ontap={() => attempt(() => rename(label))} />
					<IconButton col="2" icon={trash} size={16} label={text('generic.delete')} ontap={() => removeLabel(label)} />
				</gridLayout>
			{/each}
			<button
				class="secondary add"
				text={text('email.settings.label_add')}
				horizontalAlignment="left"
				ontap={() => attempt(addLabel)}
			/>

			<label class="heading" text={text('email.settings.filters')} />
			<label class="subtle help" text={text('email.settings.filters_help')} textWrap />
			{#each settings.filters as filter (filter.id)}
				<gridLayout columns="*, auto" class="entry">
					<stackLayout col="0" class="filter" ontap={() => openScreen({ kind: 'filter', id: filter.id })}>
						<label text={describeConditions(filter)} textWrap />
						<label class="subtle" text={describeActions(filter, settings.labels)} textWrap />
					</stackLayout>
					<IconButton
						col="1"
						icon={trash}
						size={16}
						label={text('generic.delete')}
						ontap={() => updateSettings({ filters: settings.filters.filter(({ id }) => id != filter.id) })}
					/>
				</gridLayout>
			{/each}
			<button
				class="secondary add"
				text={text('email.settings.filter_add')}
				horizontalAlignment="left"
				ontap={() => openScreen({ kind: 'filter', id: null })}
			/>

			<Accounts />

			{#if settings.trustedSenders.length}
				<label class="heading" text={text('email.settings.trusted')} />
				<label class="subtle help" text={text('email.settings.trusted_help')} textWrap />
				{#each settings.trustedSenders as address (address)}
					<gridLayout columns="*, auto" class="entry">
						<label col="0" text={address} verticalAlignment="middle" />
						<IconButton
							col="1"
							icon={trash}
							size={16}
							label={text('generic.delete')}
							ontap={() => updateSettings({ trustedSenders: settings.trustedSenders.filter(other => other != address) })}
						/>
					</gridLayout>
				{/each}
			{/if}
		</stackLayout>
	</scrollView>
</Overlay>

<style>
	.Settings {
		padding-bottom: 32;
	}

	.row {
		padding: 14 20;
	}

	.heading {
		margin: 20 20 4 20;
	}

	.help {
		margin: 0 20 4 20;
	}

	.entry {
		padding: 4 8 4 20;
	}

	.name {
		padding: 12 16;
	}

	.filter {
		padding: 8 0;
	}

	.add {
		margin: 8 20;
	}
</style>
