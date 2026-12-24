<script lang="ts">
	import { invalidate, onNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import * as ai from '@axium/ai/common';
	import { renameConversation } from '@axium/ai/actions';
	import { ConversationMenu } from '@axium/ai/components';
	import { withUpdates } from '@axium/ai/live';
	import { preferencesSchema } from '@axium/ai/client/preferences';
	import { canTransition } from '@axium/ai/transition';
	import timers from './timers.svelte.ts';
	import voice from '@axium/ai/voice';
	import { text } from '@axium/client';
	import { AppPreferencesDialog, Icon, InlineEdit, TopBarContent } from '@axium/client/components';
	import { syncedObjects } from '@axium/client/reactive';
	import TimerAlerts from './TimerAlerts.svelte';
	import Timers from './Timers.svelte';

	const { data, children } = $props();

	const synced = syncedObjects(data.sync, 'ai_conversations');
	const conversations = $derived(synced.current.toSorted((first, second) => +second.modified - +first.modified));

	let renaming = $state<string>();

	const schema = $derived(preferencesSchema(withUpdates(data.models.models).filter(ai.isUsable)));

	$effect(() => voice.useModels({ models: withUpdates(data.models.models), roles: data.models.roles }));

	$effect(() => timers.use(data.session.userId));

	/** Animates the composer between the start page and a conversation */
	onNavigate(navigation => {
		if (!canTransition()) return;
		if (navigation.from?.url.pathname != '/ai' && navigation.to?.url.pathname != '/ai') return;

		const { promise, resolve } = Promise.withResolvers<void>();
		document.startViewTransition(async () => {
			resolve();
			await navigation.complete;
		});
		return promise;
	});
</script>

<TopBarContent name={text('app_name.ai')} icon="sparkles" href="/ai" />

<div id="ai-app" class={[(page.params.id || page.url.pathname != '/ai' || page.url.searchParams.has('temporary')) && 'in-page']}>
	<nav id="ai-sidebar">
		<a href="/ai" class="new icon-text">
			<Icon i="plus" />
			<span>{text('ai.new')}</span>
		</a>
		{#each conversations as conversation (conversation.id)}
			<div class={['item', page.params.id == conversation.id && 'active']}>
				{#if renaming == conversation.id}
					<InlineEdit
						value={conversation.title}
						schema={ai.ConversationInit.shape.title}
						commit={title => renameConversation(data.sync, conversation.id, title)}
						close={() => (renaming = undefined)}
					/>
				{:else}
					<a href="/ai/{conversation.id}">{conversation.title || text('ai.untitled')}</a>
					<ConversationMenu
						sync={data.sync}
						id={conversation.id}
						tainted={conversation.tainted}
						onrename={() => (renaming = conversation.id)}
					/>
				{/if}
			</div>
		{/each}
		<div class="footer">
			<Timers />
			<a href="/ai?temporary" class="icon-text mobile-only" title={text('ai.temporary.description')}>
				<Icon i="ghost" />
				<span>{text('ai.temporary.toggle')}</span>
			</a>
			<a href="/ai/memory" class={['icon-text', page.url.pathname == '/ai/memory' && 'active']}>
				<Icon i="brain" />
				<span>{text('ai.memory.title')}</span>
			</a>
			<a href="/ai/models" class={['icon-text', page.url.pathname.startsWith('/ai/models') && 'active']}>
				<Icon i="microchip" />
				<span>{text('ai.models')}</span>
			</a>
			<AppPreferencesDialog appId="ai" userId={data.session.userId} {schema} onsave={() => invalidate('ai:setup')} />
		</div>
	</nav>

	<main id="ai-main">
		{@render children()}
	</main>
</div>

<TimerAlerts />

<style>
	#ai-app {
		display: grid;
		grid-template-columns: 15em 1fr;
		position: fixed;
		inset: var(--top-bar-height, 0px) 0 0;
	}

	#ai-sidebar {
		display: flex;
		flex-direction: column;
		gap: 0.25em;
		padding: 1em;
		overflow-y: auto;

		.new {
			justify-content: center;
			padding: 0.5em 1em;
			margin-bottom: 1em;
			border-radius: 1.5em;
			background-color: var(--bg-alt);
		}

		.item {
			display: flex;
			align-items: center;
			gap: 0.5em;
			padding: 0.5em 1em;
			border-radius: 1.5em;

			a {
				flex: 1;
				overflow: hidden;
				text-overflow: ellipsis;
				white-space: nowrap;
			}

			&:hover {
				background-color: var(--bg-alt);
			}

			&.active {
				background-color: var(--bg-accent);
				font-weight: bold;
			}
		}

		.footer {
			display: flex;
			flex-direction: column;
			gap: 0.25em;
			margin-top: auto;
			padding-top: 1em;

			> :global(:not(dialog)) {
				padding: 0.5em 1em;
				border-radius: 1.5em;
			}

			a:hover,
			a.active {
				background-color: var(--bg-alt);
			}
		}
	}

	#ai-main {
		min-width: 0;
		min-height: 0;
		margin: 0 1em 1em 0;
		border-radius: 1em;
		background-color: var(--bg-menu);
		overflow: hidden;
	}

	.mobile-only {
		display: none;
	}

	@media (width < 700px) {
		#ai-app {
			grid-template-columns: 1fr;
			grid-template-rows: minmax(0, 1fr) auto;
		}

		#ai-app.in-page {
			grid-template-rows: 1fr;
		}

		#ai-main {
			margin: 0;
			border-radius: 0;
		}

		#ai-app.in-page #ai-sidebar {
			display: none;
		}

		#ai-app:not(.in-page) #ai-main {
			background: none;
		}

		#ai-sidebar {
			gap: 0;
			padding-bottom: 0;

			.new {
				display: none;
			}

			.item {
				padding: 0.75em 1em;
			}

			.footer {
				order: -1;
				flex-direction: row;
				flex-wrap: wrap;
				gap: 0.5em;
				margin: 0 0 0.75em;
				padding: 0;

				> :global(a),
				> :global(button.icon-text) {
					flex: 1;
					justify-content: center;
					background-color: var(--bg-alt);
				}

				> :global(a.active) {
					background-color: var(--bg-accent);
				}

				> :global(:is(a, button.icon-text) span) {
					position: absolute;
					width: 1px;
					height: 1px;
					overflow: hidden;
					clip-path: inset(50%);
					white-space: nowrap;
				}

				> :global(.timer) {
					flex-basis: 100%;
				}
			}

			.mobile-only {
				display: inline-flex;
			}
		}
	}
</style>
