<script lang="ts">
	import { afterNavigate, beforeNavigate, goto, refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import { fetchAPI, text } from '@axium/client';
	import { Icon, TopBarContent } from '@axium/client/components';
	import { decodeColor } from '@axium/core/color';
	import { Composer } from '@axium/email/components';
	import { setContext } from 'svelte';
	import { emailApp, labelPrefix, type EmailApp } from './context.js';
	import './email.css';

	const { data, children } = $props();

	let composer = $state<ReturnType<typeof Composer>>(),
		sidebar = $state<HTMLDivElement>(),
		searchInput = $state<HTMLInputElement>(),
		settings = $derived(data.settings),
		counts = $derived(data.counts);

	const user = $derived(data.session.user);
	const current = $derived(page.params.folder);
	const searched = $derived(page.url.searchParams.get('search') ?? '');

	async function refreshCounts() {
		counts = await fetchAPI('GET', 'users/:id/email/counts', {}, user.id);
	}

	function search(value: string) {
		const query = value.trim() && '?search=' + encodeURIComponent(value.trim());
		void goto(`/email/${current ?? 'inbox'}${query}`, { reset: false });
	}

	setContext<EmailApp>(emailApp, {
		get user() {
			return user;
		},
		get settings() {
			return settings;
		},
		composer: () => composer,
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

	const folders = [
		['inbox', 'inbox'],
		['starred', 'star'],
		['sent', 'paper-plane'],
		['drafts', 'file-lines'],
		['archive', 'box-archive'],
		['spam', 'triangle-exclamation'],
		['trash', 'trash'],
	] as const;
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
		{#each folders as [name, icon] (name)}
			{const count = $derived(name == 'inbox' || name == 'spam' || name == 'drafts' ? counts[name] : 0)}
			<a href="/email/{name}" class={['email-sidebar-item', 'icon-text', current == name && 'active']}>
				<Icon i={icon} --size="16px" />
				<span>{text(`email.${name}`)}</span>
				{#if count}<span class="count">{count}</span>{/if}
			</a>
		{/each}
		{#if settings.labels.length}
			<span class="heading subtle">{text('email.labels')}</span>
			{#each settings.labels as label (label.id)}
				{const folder = $derived(labelPrefix + label.id)}
				<a href="/email/{folder}" class={['email-sidebar-item', 'icon-text', current == folder && 'active']}>
					<Icon i="tag" --size="16px" --fill="color-mix(in srgb, {decodeColor(label.color)}, var(--fg-normal))" />
					<span>{label.name}</span>
				</a>
			{/each}
		{/if}
		<a href="/email/settings" class={['email-sidebar-item', 'icon-text', page.url.pathname == '/email/settings' && 'active']}>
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
		onSent={() => refreshAll()}
		onDraftChanged={() => void (current == 'drafts' ? refreshAll() : refreshCounts())}
	/>
</div>
