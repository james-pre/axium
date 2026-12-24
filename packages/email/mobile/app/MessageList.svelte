<script lang="ts">
	import { affectedIds, fromDraft, listEmails, newMessage, viewQuery } from '@axium/email/client';
	import type { Email } from '@axium/email/common';
	import type { AccountInfo } from '@axium/mobile/account';
	import AppHeader from '@axium/mobile/components/AppHeader';
	import FloatingButton from '@axium/mobile/components/FloatingButton';
	import IconButton from '@axium/mobile/components/IconButton';
	import LoadStatus from '@axium/mobile/components/LoadStatus';
	import SearchField from '@axium/mobile/components/SearchField';
	import bars from '@axium/mobile/icons/bars';
	import checkDouble from '@axium/mobile/icons/check-double';
	import ellipsis from '@axium/mobile/icons/ellipsis-vertical';
	import pen from '@axium/mobile/icons/pen';
	import trash from '@axium/mobile/icons/trash';
	import xmark from '@axium/mobile/icons/xmark';
	import type { Loader } from '@axium/mobile/loader.svelte';
	import { attempt, clearFloatingButton, haptic, onBack, showMenu } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { Template } from '@nativescript-community/svelte-native/components';
	import { onDestroy } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { chooseView, emptyFolder, messageActions, removeWithConfirmation, viewName } from './actions';
	import { loadContent } from './contents';
	import MessageRow from './MessageRow.svelte';
	import { navigation, openScreen } from './screens.svelte';
	import { changeMessages, store, sync } from './store.svelte';

	const { account, loader, ...rest }: { account: AccountInfo; loader: Loader; [key: string]: unknown } = $props();

	const selection = new SvelteSet<string>();

	let search = $state('');

	const { view } = $derived(navigation);
	const emails = $derived(listEmails(store.mailbox.emails, viewQuery(view, search.trim() || undefined)));
	const selected = $derived(emails.filter(email => selection.has(email.id)));

	$effect(() => {
		void view;
		selection.clear();
		search = '';
	});

	function toggle({ id }: Email): void {
		haptic();
		if (!selection.delete(id)) selection.add(id);
	}

	async function open(email: Email): Promise<void> {
		if (selection.size) return toggle(email);
		if (email.folder != 'drafts') return openScreen({ kind: 'thread', id: email.id });
		const composition = fromDraft(store.user, { ...email, ...(await loadContent(email)) });
		openScreen({ kind: 'composer', id: email.id, composition, isNew: false });
	}

	function compose(): void {
		const composition = newMessage(store.user, store.settings.signature);
		openScreen({ kind: 'composer', id: crypto.randomUUID(), composition, isNew: true });
	}

	/** The messages in the listed folder that an action on some rows applies to */
	function affected(rows: Email[]): Email[] {
		const ids = new Set(affectedIds(rows));
		return store.mailbox.emails.filter(({ id }) => ids.has(id));
	}

	async function remove(): Promise<void> {
		if (await removeWithConfirmation(affected(selected))) selection.clear();
	}

	const emptyText = $derived(text(search ? 'email.empty_search' : view == 'inbox' ? 'email.empty_inbox' : 'email.empty_folder'));

	onDestroy(
		onBack(() => {
			if (selection.size) selection.clear();
			else if (search) search = '';
			else if (view != 'inbox') navigation.view = 'inbox';
			else return false;
			return true;
		})
	);
</script>

<gridLayout rows="auto, auto, *" {...rest}>
	{#if selected.length}
		<gridLayout row="0" columns="auto, *, auto, auto, auto" class="selection">
			<IconButton col="0" icon={xmark} label={text('email.clear_selection')} ontap={() => selection.clear()} />
			<label col="1" class="selected" text={text('email.selected', { count: selected.length })} verticalAlignment="middle" />
			<IconButton
				col="2"
				icon={checkDouble}
				label={text('email.select_all')}
				ontap={() => emails.forEach(({ id }) => selection.add(id))}
			/>
			<IconButton col="3" icon={trash} label={text('generic.delete')} ontap={remove} />
			{#if view != 'drafts'}
				<IconButton
					col="4"
					icon={ellipsis}
					label={text('mobile.more')}
					ontap={() => showMenu(...messageActions(selected, affectedIds(selected), () => selection.clear()))}
				/>
			{/if}
		</gridLayout>
	{:else}
		<gridLayout row="0" columns="auto, *" class="header">
			<IconButton col="0" icon={bars} label={text('email.mobile.menu')} ontap={chooseView} />
			<AppHeader col="1" title={viewName(view)} {account} {sync} refresh={loader.run} ontitle={chooseView} paddingLeft={4} />
		</gridLayout>
	{/if}

	<gridLayout row="1" columns="*, auto">
		<SearchField col="0" bind:value={search} hint={text('email.search')} margin="8 16" />
		{#if (view == 'trash' || view == 'spam') && emails.length && !search}
			{const folder = $derived(view)}
			<button col="1" class="danger" text={text('email.empty')} margin="8 16 8 0" ontap={() => attempt(() => emptyFolder(folder))} />
		{/if}
	</gridLayout>

	<pullToRefresh row="2" refreshing={loader.loading && store.mailbox.ready} onrefresh={loader.run}>
		<listView items={emails} separatorColor="transparent" onloaded={clearFloatingButton}>
			<Template>
				{#snippet children({ item })}
					{const email = $derived(item as Email)}
					<MessageRow
						{email}
						selected={selection.has(email.id)}
						selecting={selection.size > 0}
						unsent={store.mailbox.unsent.has(email.id)}
						onopen={() => attempt(() => open(email))}
						onselect={() => toggle(email)}
						onstar={() => attempt(() => changeMessages(affectedIds([email]), { starred: !email.starred }))}
					/>
				{/snippet}
			</Template>
		</listView>
	</pullToRefresh>

	{#if !store.mailbox.ready}
		<LoadStatus row="2" error={loader.error} onretry={loader.run} />
	{:else if !emails.length}
		<label row="2" class="subtle list-message" text={emptyText} textWrap verticalAlignment="top" />
	{/if}

	{#if !selection.size}
		<FloatingButton row="2" icon={pen} accessibilityLabel={text('email.compose')} ontap={compose} />
	{/if}
</gridLayout>

<style>
	.header {
		padding-left: 8;
	}

	.selection {
		padding: 9 8 5 8;
	}

	.selected {
		font-size: 20;
		color: var(--fg-strong);
	}
</style>
