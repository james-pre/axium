<script lang="ts">
	import { afterNavigate, beforeNavigate, goto, refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import { fetchAPI, text } from '@axium/client';
	import { Icon, TopBarContent } from '@axium/client/components';
	import { decodeColor } from '@axium/core/color';
	import { findAccount, labelPrefix, separateAccounts, viewCount, viewIcons, type NamedView } from '@axium/email/client';
	import { Composer } from '@axium/email/components';
	import { setContext } from 'svelte';
	import { emailApp, type EmailApp } from './context.js';
	import './email.css';

	const { data, children } = $props();

	let composer = $state<ReturnType<typeof Composer>>(),
		sidebar = $state<HTMLDivElement>(),
		searchInput = $state<HTMLInputElement>(),
		settings = $derived(data.settings),
		counts = $derived(data.counts);

	const user = $derived({ ...data.session.user, accounts: data.accounts });
	const separate = $derived(separateAccounts(user));
	const account = $derived(findAccount(user, data.account));
	const current = $derived(page.params.folder);
	const searched = $derived(page.url.searchParams.get('search') ?? '');

	async function refreshCounts() {
		counts = await fetchAPI('GET', 'users/:id/email/counts', { account: data.account }, user.id);
	}

	function link(path: string, search?: string): string {
		const query = new URLSearchParams();
		if (data.account) query.set('account', data.account);
		if (search) query.set('search', search);
		return `/email/${path}${query.size ? '?' + query : ''}`;
	}

	function search(value: string) {
		void goto(link(current ?? 'inbox', value.trim()), { reset: false });
	}

	setContext<EmailApp>(emailApp, {
		get user() {
			return user;
		},
		get settings() {
			return settings;
		},
		composer: () => composer,
		link,
		search,
		focusSearch: () => searchInput?.focus(),
		toggleSidebar: () => sidebar?.classList.toggle('active'),
		async updateSettings(changes) {
			settings = await fetchAPI('PATCH', 'users/:id/email/settings', changes, user.id);
		},
		refreshCounts,
	});

	beforeNavigate(async ({ to, willUnload, cancel }) => {
		if (willUnload) {
			if (composer?.hasUnsavedChanges()) cancel();
			return;
		}

		if (!to || to.url.pathname.startsWith('/email') || !composer?.isOpen()) return;
		cancel();
		if (await composer.close()) await goto(to.url);
	});

	afterNavigate(() => sidebar?.classList.remove('active'));

	const views = Object.keys(viewIcons) as NamedView[];
</script>

<TopBarContent name={text('app_name.email')} icon="envelope" href="/email">
	<form
		id="email-search"
		role="search"
		onsubmit={event => {
			event.preventDefault();
			search(searchInput?.value ?? '');
		}}
	>
		<Icon i="magnifying-glass" />
		<input
			bind:this={searchInput}
			type="search"
			placeholder={text('email.search')}
			aria-label={text('email.search')}
			title={text('email.search_help')}
			value={searched}
			oninput={event => !event.currentTarget.value && searched && search('')}
		/>
	</form>
</TopBarContent>

<div id="email-app">
	<div id="email-sidebar" bind:this={sidebar}>
		<button type="button" class="compose icon-text" onclick={() => composer?.compose()}>
			<Icon i="pen" />
			<span>{text('email.compose')}</span>
		</button>
		{#if separate.length}
			{#each [undefined, ...separate] as mailbox (mailbox?.id)}
				<a
					href="/email/inbox{mailbox ? `?account=${mailbox.id}` : ''}"
					class={['email-sidebar-item', 'icon-text', data.account == mailbox?.id && 'active']}
					title={mailbox?.address}
				>
					<Icon i={mailbox ? 'at' : 'envelopes-bulk'} --size="16px" />
					<span>{mailbox?.name ?? text('email.accounts.server_mailbox')}</span>
				</a>
			{/each}
			<span class="heading subtle">{text('email.folders')}</span>
		{/if}
		{#each views as name (name)}
			{const count = $derived(viewCount(name, counts))}
			<a href={link(name)} class={['email-sidebar-item', 'icon-text', current == name && 'active']}>
				<Icon i={viewIcons[name]} --size="16px" />
				<span>{text(`email.${name}`)}</span>
				{#if count}<span class="count">{count}</span>{/if}
			</a>
		{/each}
		{#if settings.labels.length}
			<span class="heading subtle">{text('email.labels')}</span>
			{#each settings.labels as label (label.id)}
				{const folder = $derived(labelPrefix + label.id)}
				<a href={link(folder)} class={['email-sidebar-item', 'icon-text', current == folder && 'active']}>
					<Icon i="tag" --size="16px" --fill="color-mix(in srgb, {decodeColor(label.color)}, var(--fg-normal))" />
					<span>{label.name}</span>
				</a>
			{/each}
		{/if}
		<a href={link('settings')} class={['email-sidebar-item', 'icon-text', page.url.pathname == '/email/settings' && 'active']}>
			<Icon i="gear" --size="16px" />
			<span>{text('email.settings.$title')}</span>
		</a>
	</div>

	{@render children()}

	{#if current && !page.params.id}
		<button type="button" class="mobile-only mobile-float-right mobile-button icon-text" onclick={() => composer?.compose()}>
			<Icon i="pen" />
			<span>{text('email.compose')}</span>
		</button>
	{/if}

	<Composer
		bind:this={composer}
		{user}
		signature={settings.signature}
		accountId={account?.id}
		onSent={() => refreshAll()}
		onDraftChanged={() => void (current == 'drafts' ? refreshAll() : refreshCounts())}
	/>
</div>
