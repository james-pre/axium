<script lang="ts">
	import check from '@axium/mobile/icons/check';
	import type { MenuHeader, MenuItem } from '@axium/mobile/ui';
	import { closeModal } from '@nativescript-community/svelte-native';
	import { Template } from '@nativescript-community/svelte-native/components';
	import { Screen, type EventData, type ListView } from '@nativescript/core';
	import Icon from './Icon.svelte';
	import Sheet from './Sheet.svelte';

	const { entries }: { entries: (MenuItem | MenuHeader)[] } = $props();

	const rowHeight = 52;
	const fullHeight = entries.length * (rowHeight + 1);
	const height = Math.min(fullHeight, Screen.mainScreen.heightDIPs * 0.7);

	function setup(event: EventData): void {
		const listView = event.object as ListView;
		listView.android?.setVerticalScrollBarEnabled(fullHeight > height);
		const selected = entries.findIndex(entry => 'selected' in entry && entry.selected);
		if (selected > 1) listView.scrollToIndex(selected - 1);
	}
</script>

<Sheet>
	<listView
		items={entries}
		{height}
		{rowHeight}
		itemTemplateSelector={(entry: MenuItem | MenuHeader) => ('header' in entry ? 'header' : 'item')}
		onitemTap={event => 'action' in entries[event.index] && closeModal(event.index)}
		onloaded={setup}
		separatorColor="transparent"
	>
		<Template key="item">
			{#snippet children({ item })}
				{const entry = $derived(item as MenuItem)}
				<gridLayout rows="auto" columns="auto, *, auto" class={entry.danger ? 'MenuItem danger' : 'MenuItem'}>
					{#if entry.icon}
						<Icon
							col="0"
							icon={entry.icon}
							size={18}
							class={entry.danger ? 'danger' : ''}
							verticalAlignment="middle"
							marginRight={16}
						/>
					{/if}
					<label col="1" text={entry.text} verticalAlignment="middle" />
					{#if entry.selected}
						<Icon col="2" icon={check} size={16} class="accent" verticalAlignment="middle" />
					{/if}
				</gridLayout>
			{/snippet}
		</Template>
		<Template key="header">
			{#snippet children({ item })}
				<label class="MenuHeader" text={(item as MenuHeader).header} verticalAlignment="bottom" />
			{/snippet}
		</Template>
	</listView>
</Sheet>

<style>
	ListView {
		background-color: transparent;
	}

	.MenuItem {
		padding: 0 16;
		font-size: 17;
		border-radius: 12;
	}

	.MenuItem.danger {
		color: var(--fg-danger);
	}

	.MenuHeader {
		padding: 0 16 8 16;
		font-weight: bold;
	}
</style>
