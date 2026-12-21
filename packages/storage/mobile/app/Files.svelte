<script lang="ts">
	import type { AccountInfo } from '@axium/mobile/account';
	import AppHeader from '@axium/mobile/components/AppHeader';
	import FloatingButton from '@axium/mobile/components/FloatingButton';
	import Icon from '@axium/mobile/components/Icon';
	import NavigationBar from '@axium/mobile/components/NavigationBar';
	import arrowsRotate from '@axium/mobile/icons/arrows-rotate';
	import ellipsis from '@axium/mobile/icons/ellipsis-vertical';
	import folders from '@axium/mobile/icons/folders';
	import gearComplex from '@axium/mobile/icons/gear-complex';
	import plus from '@axium/mobile/icons/plus';
	import trash from '@axium/mobile/icons/trash';
	import trashCanXmark from '@axium/mobile/icons/trash-can-xmark';
	import userGroup from '@axium/mobile/icons/user-group';
	import { syncWhileOpen } from '@axium/mobile/sync';
	import { attempt, confirmAction, errorMessage, onBack, showMenu, toast } from '@axium/mobile/ui';
	import { getDirectoryMetadata } from '@axium/storage/client';
	import type { StorageItemMetadata } from '@axium/storage/common';
	import { text } from '@james-pre/locales';
	import type { ScrollView } from '@nativescript/core';
	import { onDestroy } from 'svelte';
	import { addMenu, itemActions, itemMenu } from './actions';
	import ItemList from './ItemList.svelte';
	import Preview from './Preview.svelte';
	import { emptyTrash, load, loadUsage, openStorage, parentsOf, store } from './store.svelte';
	import LargestFiles from './LargestFiles.svelte';
	import Settings from './Settings.svelte';
	import Synced from './Synced.svelte';
	import { storageSync } from './sync';

	const { account }: { account: AccountInfo } = $props();

	const sync = storageSync(account);

	const tabs = ['files', 'trash', 'shared', 'synced', 'settings'] as const;

	const tabIcons = { files: folders, trash, shared: userGroup, synced: arrowsRotate, settings: gearComplex };

	let tab = $state<(typeof tabs)[number]>('files'),
		/** The folders opened in the current tab, outermost first */
		trail = $state<StorageItemMetadata[]>([]),
		previewing = $state<StorageItemMetadata | null>(null),
		/** Whether Settings shows the largest files */
		largest = $state(false),
		/** The contents of the open folder, when the device doesn't sync them because it is shared with the user */
		fetched = $state<StorageItemMetadata[] | null>(null),
		loading = $state(false),
		error = $state<string | null>(null),
		pathView = $state<ScrollView>();

	const folder = $derived(trail.at(-1));
	const owned = $derived(!folder || folder.userId == account.userId);
	const hidden = $derived(new Set(store.syncs.filter(sync => sync.hidden).map(sync => sync.itemId)));
	const trashed = $derived(store.items.filter(item => item.trashedAt && item.userId == account.userId));

	const items = $derived.by(() => {
		if (folder && !owned) return sortByName(fetched ?? []);
		if (folder) return sortByName(store.items.filter(item => item.parentId == folder.id && !item.trashedAt));
		if (tab == 'trash') return trashed.toSorted((first, second) => +second.trashedAt! - +first.trashedAt!);
		if (tab == 'shared')
			return store.items
				.filter(item => item.userId != account.userId && !store.items.some(other => other.id == item.parentId))
				.toSorted((first, second) => +second.modifiedAt - +first.modifiedAt);
		return sortByName(
			store.items.filter(item => !item.parentId && !item.trashedAt && item.userId == account.userId && !hidden.has(item.id))
		);
	});

	function sortByName(unsorted: StorageItemMetadata[]): StorageItemMetadata[] {
		return unsorted.toSorted((first, second) => {
			const directories = +(second.type == 'inode/directory') - +(first.type == 'inode/directory');
			if (store.preferences.sort_folders_first && directories) return directories;
			return first.name.localeCompare(second.name);
		});
	}

	/** Brings everything up to date, keeping the saved files when that fails, such as offline. */
	async function refresh(): Promise<void> {
		loading = true;
		error = null;
		try {
			await load(account.userId);
			if (tab == 'settings') await loadUsage(account.userId);
			if (folder && !owned) fetched = await getDirectoryMetadata(folder.id);
		} catch (thrown) {
			error = errorMessage(thrown);
		} finally {
			loading = false;
		}
	}

	$effect(() => {
		fetched = null;
		if (!folder || owned) return;
		const { id } = folder;
		getDirectoryMetadata(id)
			.then(contents => folder?.id == id && (fetched = contents))
			.catch(thrown => (error = errorMessage(thrown)));
	});

	/** Scrolls the path to the open folder. */
	$effect(() => {
		void trail.length;
		setTimeout(() => pathView?.scrollToHorizontalOffset(pathView.scrollableWidth, false));
	});

	function open(item: StorageItemMetadata): void {
		if (item.type == 'inode/directory') trail.push(item);
		else previewing = item;
	}

	function selectTab(selected: (typeof tabs)[number]): void {
		tab = selected;
		trail = [];
		largest = false;
	}

	async function clearTrash(): Promise<void> {
		const message = `${text('page.files.trash_page.clear_confirm', { count: trashed.length })}\n${text('generic.action_irreversible')}`;
		if (!(await confirmAction(message, text('page.files.trash_page.delete')))) return;
		await emptyTrash(account.userId);
		toast(text('page.files.trash_page.clear_success'));
	}

	function menu(): Promise<void> {
		return showMenu(
			{ header: folder?.name ?? text(`page.files.tab.${tab}`) },
			...(folder ? itemActions(folder, account, () => trail.pop()) : []),
			tab == 'trash' &&
				!!trashed.length && { icon: trashCanXmark, text: text('page.files.trash_page.clear'), danger: true, action: clearTrash }
		);
	}

	onDestroy(openStorage(account));
	onDestroy(syncWhileOpen(sync));
	onDestroy(
		onBack(() => {
			if (previewing) previewing = null;
			else if (largest) largest = false;
			else if (trail.length) trail.pop();
			else if (tab != 'files') tab = 'files';
			else return false;
			return true;
		})
	);
	void refresh();
</script>

<gridLayout rows="auto, auto, *, auto" class="Files" androidOverflowEdge="bottom">
	<AppHeader row="0" title={text('app_name.files')} {account} {sync} {refresh}>
		{#if folder || (tab == 'trash' && trashed.length)}
			<gridLayout class="header-action" verticalAlignment="middle" ontap={() => attempt(menu)}>
				<Icon icon={ellipsis} size={20} />
			</gridLayout>
		{/if}
	</AppHeader>

	<stackLayout row="1">
		{#if largest}
			<stackLayout orientation="horizontal" class="path">
				<label text={text('page.files.tab.settings')} class="crumb" ontap={() => (largest = false)} />
				<label text="/" class="separator" />
				<label text={text('storage.mobile.largest_files')} class="crumb current" />
			</stackLayout>
		{:else if trail.length}
			<scrollView
				orientation="horizontal"
				scrollBarIndicatorVisible={false}
				onloaded={event => (pathView = event.object as ScrollView)}
			>
				<stackLayout orientation="horizontal" class="path">
					<label text={tab == 'files' ? '~' : text(`page.files.tab.${tab}`)} class="crumb" ontap={() => (trail = [])} />
					{#each trail as crumb, index (crumb.id)}
						<label text="/" class="separator" />
						<label
							text={crumb.name}
							class={index == trail.length - 1 ? 'crumb current' : 'crumb'}
							ontap={() => (trail = trail.slice(0, index + 1))}
						/>
					{/each}
				</stackLayout>
			</scrollView>
		{/if}
		{#if store.upload}
			<stackLayout class="upload">
				<label class="subtle" text={store.upload.label} />
				<progress value={store.upload.uploaded} maxValue={store.upload.total || 1} />
			</stackLayout>
		{/if}
	</stackLayout>

	<gridLayout row="2">
		{#if !store.ready}
			{#if error}
				<label class="error list-message" text={error} textWrap verticalAlignment="top" />
			{:else}
				<activityIndicator busy verticalAlignment="top" marginTop={32} />
			{/if}
		{:else if tab == 'synced' && !trail.length}
			<Synced
				refreshing={loading}
				onrefresh={refresh}
				onopen={sync => {
					tab = 'files';
					trail = [...parentsOf(sync.item), sync.item];
				}}
			/>
		{:else if tab == 'settings' && largest}
			<LargestFiles refreshing={loading} onrefresh={refresh} onopen={open} onmenu={item => attempt(() => itemMenu(item, account))} />
		{:else if tab == 'settings' && !trail.length}
			<Settings {account} onlargest={() => (largest = true)} />
		{:else}
			<ItemList
				{items}
				empty={folder
					? text('storage.List.empty')
					: tab == 'trash'
						? text('page.files.trash_page.empty')
						: tab == 'shared'
							? text('page.files.shared.empty')
							: text('storage.List.empty')}
				showPath={tab == 'trash' && store.preferences.full_path_in_special}
				refreshing={loading}
				onrefresh={refresh}
				onopen={open}
				onmenu={item => attempt(() => itemMenu(item, account))}
			/>
		{/if}

		{#if tab == 'files' || trail.length}
			<FloatingButton icon={plus} ontap={() => addMenu(folder?.id ?? null)} />
		{/if}

		{#if previewing}
			<Preview item={previewing} {account} onclose={() => (previewing = null)} />
		{/if}
	</gridLayout>

	<NavigationBar
		row="3"
		destinations={tabs.map(id => ({
			id,
			icon: tabIcons[id],
			label: text(`page.files.tab.${id}`),
		}))}
		selected={tab}
		onselect={selectTab}
	/>
</gridLayout>

<style>
	.header-action {
		padding: 8 12;
	}

	.path {
		padding: 8 20 4 20;
	}

	.crumb {
		color: var(--fg-accent);
	}

	.crumb.current {
		color: var(--fg-strong);
		font-weight: bold;
	}

	.separator {
		margin: 0 6;
		opacity: 0.69;
	}

	.upload {
		padding: 8 20 0 20;
	}

	progress {
		margin-top: 4;
		color: var(--fg-accent);
		background-color: var(--bg-alt);
	}
</style>
