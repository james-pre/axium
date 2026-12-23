<script lang="ts">
	import { goto, refreshAll } from '$app/navigation';
	import { fetchAPI, text } from '@axium/client';
	import { Selection } from '@axium/client/attachments';
	import { Icon } from '@axium/client/components';
	import { confirm } from '@axium/client/dialogs';
	import { toast, toastStatus } from '@axium/client/toast';
	import { affectedIds, changeEmails, deleteEmails, isDeletedForever, moveActions, type BulkChanges } from '@axium/email/client';
	import type { Email, EmailFolder } from '@axium/email/common';
	import { LabelMenu, MessageRow } from '@axium/email/components';
	import { getContext, untrack } from 'svelte';
	import { emailApp, labelPrefix, type EmailApp } from '../context.js';
	import { isTyping } from '../keyboard.js';

	const { data } = $props();

	const app = getContext<EmailApp>(emailApp);
	const selection = new Selection();

	let emails = $state.raw<Email[]>([]);
	let hasMore = $state(false);
	let loading = $state(false);
	let searchInput = $state<HTMLInputElement>();
	let list = $state<HTMLDivElement>();
	let shown = '';

	$effect(() => {
		const key = JSON.stringify(data.query);
		const isRefresh = key == shown;
		shown = key;

		// Messages loaded after the first page are kept when the first page is refreshed
		const oldest = data.emails.at(-1)?.received;
		const known = new Set(data.emails.map(email => email.id));
		const previous = untrack(() => emails);
		const rest = isRefresh && oldest ? previous.filter(email => email.received < oldest && !known.has(email.id)) : [];

		emails = [...data.emails, ...rest];
		if (!rest.length) hasMore = data.emails.length == data.pageSize;
		if (!isRefresh) untrack(() => selection.clear());
	});

	$effect(() => selection.setOrder(emails.map(email => email.id)));

	const label = $derived(app.settings.labels.find(label => labelPrefix + label.id == data.folder));
	const title = $derived(
		data.folder.startsWith(labelPrefix)
			? (label?.name ?? text('email.labels'))
			: text(`email.${data.folder as EmailFolder | 'starred'}`)
	);
	const selected = $derived(emails.filter(email => selection.has(email.id)));
	const unreadSelected = $derived(selected.some(isUnread));

	/** Moves that are possible for every selected message */
	const moves = $derived.by(() => {
		const [first, ...rest] = selected.map(email => moveActions(app.user, email));
		return first?.filter(({ folder }) => rest.every(actions => actions.some(action => action.folder == folder))) ?? [];
	});

	const emptyText = $derived(
		data.search ? text('email.empty_search') : data.folder == 'inbox' ? text('email.empty_inbox') : text('email.empty_folder')
	);

	function isUnread(email: Email): boolean {
		return email.conversation ? email.conversation.unread > 0 : !email.read;
	}

	async function open(email: Email) {
		if (email.folder != 'drafts') return await goto(`/email/${data.folder}/${email.id}`);
		try {
			app.composer()?.editDraft(await fetchAPI('GET', 'email/:id', {}, email.id));
		} catch (error) {
			void toast('error', error);
		}
	}

	async function change(changed: Email[], changes: BulkChanges) {
		if (!changed.length) return;
		try {
			await changeEmails(app.user.id, affectedIds(changed), changes);
			if (changes.folder) selection.clear();
			await refreshAll();
		} catch (error) {
			void toast('error', error);
		}
	}

	async function remove(removed: Email[]) {
		if (!removed.length) return;
		const ids = affectedIds(removed);

		if (removed.some(email => isDeletedForever(email.folder))) {
			const message = text('email.delete_confirm', { count: ids.length });
			if (!(await confirm(message, { danger: true, confirmText: text('email.delete_forever') }))) return;
		}

		selection.clear();
		await toastStatus(
			deleteEmails(app.user.id, ids).then(() => refreshAll()),
			text('email.toast_deleted')
		);
	}

	async function empty(folder: 'trash' | 'spam') {
		const message = text('email.empty_confirm', { folder: title });
		if (!(await confirm(message, { danger: true, confirmText: text('email.delete_forever') }))) return;
		await toastStatus(
			fetchAPI('DELETE', 'users/:id/email', { folder, ids: [] }, app.user.id).then(() => refreshAll()),
			text('email.toast_deleted')
		);
	}

	async function loadMore() {
		loading = true;
		try {
			const query = { ...data.query, limit: data.pageSize, offset: emails.length };
			const more = await fetchAPI('GET', 'users/:id/email', query, app.user.id);
			const known = new Set(emails.map(email => email.id));
			emails = [...emails, ...more.filter(email => !known.has(email.id))];
			hasMore = more.length == data.pageSize;
		} catch (error) {
			void toast('error', error);
		} finally {
			loading = false;
		}
	}

	function search(value: string) {
		const query = value.trim() && '?search=' + encodeURIComponent(value.trim());
		void goto(`/email/${data.folder}${query}`, { reset: false });
	}

	function focusRow(step: number) {
		const rows = [...(list?.querySelectorAll<HTMLElement>('.MessageRow') ?? [])];
		const current = rows.indexOf(document.activeElement as HTMLElement);
		rows[Math.min(Math.max(current + step, 0), rows.length - 1)]?.focus();
	}

	function onkeydown(event: KeyboardEvent) {
		if (isTyping(event)) return;

		const focusedId = document.activeElement?.closest<HTMLElement>('.MessageRow')?.dataset.id;
		const targets = selected.length ? selected : emails.filter(email => email.id == focusedId);

		const actions: Record<string, () => unknown> = {
			j: () => focusRow(1),
			ArrowDown: () => focusRow(1),
			k: () => focusRow(-1),
			ArrowUp: () => focusRow(-1),
			x: () => focusedId && selection.handleClick(focusedId, { shiftKey: false, ctrlKey: true, metaKey: false }),
			e: () => targets.every(email => email.folder == 'inbox') && change(targets, { folder: 'archive' }),
			u: () => change(targets, { read: targets.some(isUnread) }),
			s: () => change(targets, { starred: targets.some(email => !email.starred) }),
			'#': () => remove(targets),
			Delete: () => remove(targets),
			Escape: () => selection.clear(),
			c: () => app.composer()?.compose(),
			'/': () => searchInput?.focus(),
		};

		if (!Object.hasOwn(actions, event.key)) return;
		event.preventDefault();
		void actions[event.key]();
	}
</script>

<svelte:window {onkeydown} />

<svelte:head>
	<title>{title} — {text('app_name.email')}</title>
</svelte:head>

<div id="email-main">
	<div class="bar">
		{#if selected.length}
			<button type="button" class="reset" title={text('email.clear_selection')} onclick={() => selection.clear()}>
				<Icon i="xmark" />
			</button>
			<span class="label">{text('email.selected', { count: selected.length })}</span>
			{#if selected.length < emails.length}
				<button
					type="button"
					class="reset"
					title={text('email.select_all')}
					onclick={() => emails.forEach(email => selection.add(email.id))}
				>
					<Icon i="check-double" />
				</button>
			{/if}
			{#if data.folder != 'drafts'}
				<button
					type="button"
					class="reset"
					title={unreadSelected ? text('email.mark_read') : text('email.mark_unread')}
					onclick={() => change(selected, { read: unreadSelected })}
				>
					<Icon i={unreadSelected ? 'envelope-open' : 'envelope'} />
				</button>
				<LabelMenu labels={app.settings.labels} emails={selected} onchange={changes => change(selected, changes)} />
			{/if}
			{#each moves as { folder, icon, text } (folder)}
				<button type="button" class="reset" title={text} onclick={() => change(selected, { folder })}><Icon i={icon} /></button>
			{/each}
			<button type="button" class="reset danger" title={text('generic.delete')} onclick={() => remove(selected)}>
				<Icon i="trash" />
			</button>
		{:else}
			<button type="button" class="reset mobile-only" title={text('email.folders')} onclick={() => app.toggleSidebar()}>
				<Icon i="bars" />
			</button>
			<span class="label">{title}</span>
			<div class="search">
				<Icon i="magnifying-glass" --size="14px" />
				<input
					bind:this={searchInput}
					type="search"
					placeholder={text('email.search')}
					aria-label={text('email.search')}
					title={text('email.search_help')}
					value={data.search ?? ''}
					onchange={event => search(event.currentTarget.value)}
				/>
			</div>
			<button type="button" class="reset" onclick={() => refreshAll()} title={text('email.refresh')}>
				<Icon i="rotate-right" --size="16px" />
			</button>
			{#if (data.folder == 'trash' || data.folder == 'spam') && emails.length}
				{const folder = $derived(data.folder)}
				<button type="button" class="danger" onclick={() => empty(folder)}>{text('email.empty')}</button>
			{/if}
		{/if}
	</div>

	{#if data.search}
		<div class="search-note subtle">
			<span>{text('email.search_results', { search: data.search })}</span>
			<button type="button" class="reset" onclick={() => search('')}><u>{text('email.clear_search')}</u></button>
		</div>
	{/if}

	<div class="email-list" bind:this={list}>
		{#each emails as email (email.id)}
			<MessageRow
				{email}
				user={app.user}
				labels={app.settings.labels}
				selected={selection.has(email.id)}
				selecting={selection.size > 0}
				onopen={() => void open(email)}
				onselect={({ shiftKey }) => selection.handleClick(email.id, { shiftKey, ctrlKey: true, metaKey: false })}
				onchange={changes => change([email], changes)}
				ondelete={() => remove([email])}
			/>
		{:else}
			<div class="empty">
				<Icon i={data.search ? 'magnifying-glass' : 'envelope-open'} --size="2.5em" />
				<p class="subtle">{emptyText}</p>
			</div>
		{/each}
		{#if hasMore}
			<button type="button" class="load-more" disabled={loading} onclick={loadMore}>{text('email.load_more')}</button>
		{/if}
	</div>
</div>
