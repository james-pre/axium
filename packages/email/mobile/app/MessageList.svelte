<script lang="ts">
	import {
		affectedIds,
		findAccount,
		fromDraft,
		inMailbox,
		listEmails,
		newestOnDevices,
		newMessage,
		viewQuery,
		withOlder,
	} from '@axium/email/client';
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
	import { older } from './older.svelte';
	import { navigation, openScreen } from './screens.svelte';
	import { changeMessages, store, sync } from './store.svelte';

	const { account, loader, ...rest }: { account: AccountInfo; loader: Loader; [key: string]: unknown } = $props();

	const selection = new SvelteSet<string>();

	let search = $state('');

	const { view } = $derived(navigation);
	const query = $derived(viewQuery(view, search.trim() || undefined, navigation.account ?? undefined));
	const kept = $derived(inMailbox(store.mailbox.emails, store.user, navigation.account));
	const known = $derived(withOlder(kept, inMailbox(older.emails, store.user, navigation.account)));
	const emails = $derived(listEmails(known, query));

	/** Whether there are messages that are only on the server */
	const hasMore = $derived(!!newestOnDevices(store.user, navigation.account) && !older.isComplete(query));

	let loadingMore = $state(false),
		loadError = $state(false);

	async function loadMore(): Promise<void> {
		if (loadingMore || !hasMore) return;
		loadingMore = true;
		loadError = false;
		try {
			await older.load(store.user, query, kept);
		} catch (error) {
			console.warn('Could not load older messages:', error);
			loadError = true;
		} finally {
			loadingMore = false;
		}
	}
	const selected = $derived(emails.filter(email => selection.has(email.id)));

	$effect(() => {
		void view;
		void navigation.account;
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
		const composition = newMessage(store.user, store.settings.signature, navigation.account);
		openScreen({ kind: 'composer', id: crypto.randomUUID(), composition, isNew: true });
	}

	/** The messages in the listed folder that an action on some rows applies to */
	function affected(rows: Email[]): Email[] {
		const ids = new Set(affectedIds(rows));
		return known.filter(({ id }) => ids.has(id));
	}

	async function remove(): Promise<void> {
		if (await removeWithConfirmation(affected(selected))) selection.clear();
	}

	const mailboxTitle = $derived([viewName(view), findAccount(store.user, navigation.account)?.name].filter(name => name).join(' – '));
	const emptyText = $derived(text(search ? 'email.empty_search' : view == 'inbox' ? 'email.empty_inbox' : 'email.empty_folder'));

	onDestroy(
		onBack(() => {
			if (selection.size) selection.clear();
			else if (search) search = '';
			else if (view != 'inbox') navigation.view = 'inbox';
			else if (navigation.account) navigation.account = null;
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
			<AppHeader col="1" title={mailboxTitle} {account} {sync} refresh={loader.run} ontitle={chooseView} paddingLeft={4} />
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
		<listView
			items={hasMore ? [...emails, null] : emails}
			separatorColor="transparent"
			onloaded={clearFloatingButton}
			onloadMoreItems={loadMore}
		>
			<Template>
				{#snippet children({ item })}
					{const email = $derived(item as Email | null)}
					{#if email}
						<MessageRow
							{email}
							selected={selection.has(email.id)}
							selecting={selection.size > 0}
							unsent={store.mailbox.unsent.has(email.id)}
							onopen={() => attempt(() => open(email))}
							onselect={() => toggle(email)}
							onstar={() => attempt(() => changeMessages(affectedIds([email]), { starred: !email.starred }))}
						/>
					{:else}
						<label
							class="subtle list-message"
							text={text(loadError ? 'email.mobile.older_unavailable' : 'email.mobile.loading_older')}
							textWrap
							ontap={loadMore}
						/>
					{/if}
				{/snippet}
			</Template>
		</listView>
	</pullToRefresh>

	{#if !store.mailbox.ready}
		<LoadStatus row="2" error={loader.error} onretry={loader.run} />
	{:else if !emails.length && !hasMore}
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
