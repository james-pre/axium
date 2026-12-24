<script lang="ts">
	import type { OfflineItem } from '@axium/kino/client';
	import { offline, offlineStatus, offlineText, type OfflineGroup } from '@axium/kino/offline';
	import Icon from '@axium/mobile/components/Icon';
	import IconButton from '@axium/mobile/components/IconButton';
	import Overlay from '@axium/mobile/components/Overlay';
	import ProgressBar from '@axium/mobile/components/ProgressBar';
	import arrowRotateRight from '@axium/mobile/icons/arrow-rotate-right';
	import chevronDown from '@axium/mobile/icons/chevron-down';
	import chevronUp from '@axium/mobile/icons/chevron-up';
	import ellipsis from '@axium/mobile/icons/ellipsis-vertical';
	import film from '@axium/mobile/icons/film';
	import trash from '@axium/mobile/icons/trash';
	import { attempt, confirmAction, showMenu } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { SvelteSet } from 'svelte/reactivity';
	import { bytes } from 'utilium/format';
	import { deviceFiles, isWifiOnly } from './offline';
	import Poster from './Poster.svelte';
	import { openTarget, screens } from './screens.svelte';

	const { onclose, ...rest }: { onclose(): void; [key: string]: unknown } = $props();

	const used = $derived(offline.items.reduce((total, item) => total + item.saved, 0));

	/** Shows whose episodes are listed */
	const opened = new SvelteSet<number>();

	async function remove(items: OfflineItem[], message: string, confirmText: string): Promise<void> {
		if (await confirmAction(message, confirmText)) await offline.remove(items);
	}

	function removeNamed(items: OfflineItem[], name: string): Promise<void> {
		return remove(items, text('kino.offline.remove_confirm', { name }), text('kino.offline.remove_action'));
	}

	function openMenu(items: OfflineItem[], name: string, open: () => void): void {
		void attempt(() =>
			showMenu(
				{ header: name },
				{ icon: film, text: text('kino.offline.open'), action: open },
				items.some(item => item.state == 'failed') && {
					icon: arrowRotateRight,
					text: text('kino.offline.retry'),
					action: () => offline.retry(items),
				},
				{
					icon: trash,
					danger: true,
					text: text('kino.offline.remove'),
					action: () => removeNamed(items, name),
				}
			)
		);
	}

	function describe(items: OfflineItem[], isShow: boolean): string {
		const status = offlineStatus(items);
		if (status.state == 'failed') return status.detail ?? offlineText(status);
		if (status.state != 'ready') return offlineText(status);
		return [isShow && text('kino.offline.episodes', { count: items.length }), bytes(status.size)].filter(Boolean).join('   ');
	}

	function openGroup({ target }: OfflineGroup): void {
		screens.push({ kind: target.type, id: target.id });
	}
</script>

{#snippet progress(items: OfflineItem[])}
	{const status = $derived(offlineStatus(items))}
	{#if status.state == 'downloading'}
		<ProgressBar value={status.progress} marginTop={6} />
	{/if}
{/snippet}

{#snippet button(item: OfflineItem)}
	<IconButton
		col="2"
		icon={item.state == 'failed' ? arrowRotateRight : trash}
		size={16}
		label={text(item.state == 'failed' ? 'kino.offline.retry' : 'kino.offline.remove')}
		ontap={() => attempt(() => (item.state == 'failed' ? offline.retry([item]) : removeNamed([item], item.title)))}
	/>
{/snippet}

<Overlay title={text('kino.offline.title')} {onclose} {...rest}>
	{#snippet actions()}
		{#if offline.items.length}
			<IconButton
				icon={trash}
				label={text('kino.offline.remove_all')}
				ontap={() =>
					attempt(() => remove(offline.items, text('kino.offline.remove_all_confirm'), text('kino.offline.remove_action')))}
			/>
		{/if}
	{/snippet}

	<scrollView>
		<stackLayout class="OfflineView">
			<gridLayout rows="auto" columns="*, auto" class="setting">
				<label col="0" text={text('kino.offline.wifi_only')} verticalAlignment="middle" />
				<switch col="1" checked={isWifiOnly()} oncheckedChange={event => deviceFiles.setWifiOnly(event.object.checked)} />
			</gridLayout>
			<label
				class="subtle space"
				text={[
					text('kino.offline.used', { size: bytes(used) }),
					offline.free !== undefined && text('kino.offline.free', { size: bytes(offline.free) }),
				]
					.filter(Boolean)
					.join('   ')}
			/>

			{#each offline.groups as group (group.target.type + group.target.id)}
				{const { items, title, poster, target } = $derived(group)}
				{const isShow = $derived(target.type == 'show')}
				{const isOpen = $derived(opened.has(target.id))}
				<gridLayout
					rows="auto"
					columns="auto, *, auto"
					class="group"
					ontap={() => (!isShow ? openGroup(group) : opened.delete(target.id) || opened.add(target.id))}
					onlongPress={() => openMenu(items, title, () => openGroup(group))}
				>
					<Poster col="0" path={poster} size="w342" width={48} radius={6} marginRight={16} />
					<stackLayout col="1" verticalAlignment="middle">
						<label class="name" text={title} textWrap maxLines={2} />
						<label
							class={offlineStatus(items).state == 'failed' ? 'detail error' : 'detail subtle'}
							text={describe(items, isShow)}
							textWrap
						/>
						{@render progress(items)}
					</stackLayout>
					{#if isShow}
						<stackLayout col="2" orientation="horizontal" verticalAlignment="middle">
							<Icon icon={isOpen ? chevronUp : chevronDown} size={14} class="subtle" verticalAlignment="middle" />
							<IconButton
								icon={ellipsis}
								size={18}
								label={text('mobile.more')}
								ontap={() => openMenu(items, title, () => openGroup(group))}
							/>
						</stackLayout>
					{:else}
						{@render button(items[0])}
					{/if}
				</gridLayout>

				{#if isShow && isOpen}
					{#each items as item (JSON.stringify(item.target))}
						<gridLayout rows="auto" columns="*, auto, auto" class="episode" ontap={() => openTarget(item.target)}>
							<stackLayout col="0" verticalAlignment="middle">
								<label text={item.title} textWrap maxLines={2} />
								<label
									class={item.state == 'failed' ? 'detail error' : 'detail subtle'}
									text={[
										item.target.type == 'episode' &&
											text('kino.episode_code', { season: item.target.season, episode: item.target.episode }),
										describe([item], false),
									]
										.filter(Boolean)
										.join('   ')}
									textWrap
								/>
								{@render progress([item])}
							</stackLayout>
							{@render button(item)}
						</gridLayout>
					{/each}
				{/if}
			{:else}
				<label class="subtle list-message" text={text('kino.offline.empty')} textWrap />
			{/each}
		</stackLayout>
	</scrollView>
</Overlay>

<style>
	.OfflineView {
		padding-bottom: 32;
	}

	.setting {
		padding: 8 20;
	}

	.space {
		margin: 0 20 12 20;
		font-size: 14;
	}

	.group {
		padding: 8 8 8 20;
	}

	.name {
		font-weight: bold;
		color: var(--fg-strong);
	}

	.detail {
		font-size: 13;
	}

	.episode {
		padding: 8 8 8 84;
	}
</style>
