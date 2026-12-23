<script lang="ts">
	import { afterNavigate, refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import { fetchAPI, text } from '@axium/client';
	import { Icon, TopBarContent } from '@axium/client/components';
	import { decodeColor } from '@axium/core/color';
	import { Composer } from '@axium/email/components';
	import { setContext } from 'svelte';
	import { emailApp, labelPrefix, type EmailApp } from './context.js';
	import './email.css';

	const { data, children } = $props();

	let composer = $state<ReturnType<typeof Composer>>();
	let sidebar = $state<HTMLDivElement>();
	let settings = $derived(data.settings);
	let counts = $derived(data.counts);

	const user = $derived(data.session.user);
	const current = $derived(page.params.folder);

	async function refreshCounts() {
		counts = await fetchAPI('GET', 'users/:id/email/counts', {}, user.id);
	}

	setContext<EmailApp>(emailApp, {
		get user() {
			return user;
		},
		get settings() {
			return settings;
		},
		composer: () => composer,
		toggleSidebar: () => sidebar?.classList.toggle('active'),
		async updateSettings(changes) {
			settings = await fetchAPI('PATCH', 'users/:id/email/settings', changes, user.id);
		},
		refreshCounts,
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

<TopBarContent name={text('app_name.email')} icon="envelope" href="/email" />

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
