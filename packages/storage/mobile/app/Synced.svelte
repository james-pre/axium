<script lang="ts">
	import Icon from '@axium/mobile/components/Icon';
	import { showForm } from '@axium/mobile/forms';
	import arrowUpRight from '@axium/mobile/icons/arrow-up-right-from-square';
	import eyeSlash from '@axium/mobile/icons/eye-slash';
	import folder from '@axium/mobile/icons/folder';
	import trash from '@axium/mobile/icons/trash';
	import { attempt, confirmAction, toast } from '@axium/mobile/ui';
	import { getRecursiveMetadata, updateItemMetadata, updateSync } from '@axium/storage/client';
	import { StorageSyncSettings, type StorageSyncInfo } from '@axium/storage/common';
	import { newlyExcluded, SyncRules } from '@axium/storage/rules';
	import { text } from '@james-pre/locales';
	import { relativeToDate } from 'utilium/format';
	import { store } from './store.svelte';

	const {
		refreshing,
		onrefresh,
		onopen,
		...rest
	}: {
		refreshing: boolean;
		onrefresh(): void;
		/** Opens the synced folder in Files */
		onopen(sync: StorageSyncInfo): void;
		[key: string]: unknown;
	} = $props();

	function summary(sync: StorageSyncInfo): string {
		const [latest] = sync.devices
			.filter(device => device.lastSynced)
			.toSorted((first, second) => +second.lastSynced! - +first.lastSynced!);
		if (!latest) return text('page.files.synced.never');
		return text('page.files.synced.device_summary', { host: latest.host, time: relativeToDate(latest.lastSynced!) });
	}

	/** Asks whether to trash the items on the server that new rules exclude, like on the web. */
	async function offerTrash(excluded: [string, { id: string }][]): Promise<void> {
		if (!excluded.length) return;

		const paths = excluded.slice(0, 5).map(([path]) => path);
		if (excluded.length > 5) paths.push('…');

		const message = text('page.files.synced.excluded_confirm', { count: excluded.length, paths: paths.join(', ') });
		if (!(await confirmAction(message, text('page.files.synced.excluded_trash')))) return;

		await Promise.all(excluded.map(([, item]) => updateItemMetadata(item.id, { trash: true })));
	}

	async function editSettings(sync: StorageSyncInfo): Promise<void> {
		const settings = await showForm({
			title: sync.item.name,
			schema: StorageSyncSettings,
			initial: { rules: sync.rules, hidden: sync.hidden },
			submitText: text('page.files.synced.save'),
		});
		if (!settings) return;

		const items = await getRecursiveMetadata(sync.itemId);
		const remote = new Map(items.map(item => [item.path, { id: item.id, directory: item.type == 'inode/directory' }]));
		const excluded = newlyExcluded(remote, new SyncRules(sync.rules), new SyncRules(settings.rules));

		const updated = await updateSync(sync.itemId, settings);
		store.syncs = store.syncs.map(other => (other.itemId == sync.itemId ? { ...other, ...updated } : other));
		toast(text('page.files.synced.saved'));

		await offerTrash(excluded);
	}
</script>

<gridLayout {...rest}>
	<pullToRefresh {refreshing} {onrefresh}>
		<scrollView>
			<stackLayout class="rows">
				{#each store.syncs as sync (sync.itemId)}
					<gridLayout
						rows="auto, auto"
						columns="auto, *, auto"
						class={sync.item.trashedAt ? 'sync trashed' : 'sync'}
						ontap={() => attempt(() => editSettings(sync))}
					>
						<Icon
							row="0"
							rowSpan="2"
							col="0"
							icon={folder}
							size={22}
							class="accent"
							verticalAlignment="middle"
							marginRight={16}
						/>
						<stackLayout row="0" col="1" orientation="horizontal">
							<label text={sync.item.name} />
							{#if sync.hidden}
								<Icon icon={eyeSlash} size={12} verticalAlignment="middle" marginLeft={8} />
							{/if}
							{#if sync.item.trashedAt}
								<Icon icon={trash} size={12} verticalAlignment="middle" marginLeft={8} />
							{/if}
						</stackLayout>
						<label row="1" col="1" class="subtle" text={summary(sync)} />
						<label
							row="1"
							col="2"
							class="subtle"
							text={text('page.files.synced.usage', {
								size: sync.usage.size.toLocaleString(),
								count: sync.usage.items,
							})}
						/>
						{#if !sync.item.trashedAt}
							<gridLayout row="0" col="2" class="open" horizontalAlignment="right" ontap={() => onopen(sync)}>
								<Icon icon={arrowUpRight} size={14} />
							</gridLayout>
						{/if}
					</gridLayout>
				{/each}
			</stackLayout>
		</scrollView>
	</pullToRefresh>

	{#if !store.syncs.length}
		<label class="subtle list-message" text={text('page.files.synced.empty')} textWrap verticalAlignment="top" />
	{/if}
</gridLayout>

<style>
	.rows {
		padding: 4 0 24 0;
	}

	.sync {
		padding: 10 20;
	}

	.sync.trashed {
		opacity: 0.6;
	}

	.open {
		padding: 0 0 4 12;
	}
</style>
