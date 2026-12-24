<script lang="ts">
	import { beforeNavigate, goto } from '$app/navigation';
	import { Chat, chatState, isCompactable, isGenerating, toolResults, type ChatState } from '@axium/ai/client/chat';
	import * as ai from '@axium/ai/common';
	import { text } from '@axium/client';
	import { Icon, InlineEdit } from '@axium/client/components';
	import { confirm } from '@axium/client/dialogs';
	import type { SyncStore } from '@axium/client/sync';
	import { toast } from '@axium/client/toast';
	import { tick, type Snippet } from 'svelte';
	import { renameConversation } from './actions.js';
	import BackLink from './BackLink.svelte';
	import ChatMessage from './ChatMessage.svelte';
	import CompactionSummary from './CompactionSummary.svelte';
	import Composer from './Composer.svelte';
	import ContextMeter from './ContextMeter.svelte';
	import ConversationMenu from './ConversationMenu.svelte';
	import ConversationPermissions from './ConversationPermissions.svelte';
	import { attach } from '@axium/ai/client/sandbox';
	import SandboxFiles from './SandboxFiles.svelte';
	import { viewTransition } from './transition.js';
	import voice from './voice.svelte.js';

	const {
		conversation,
		models,
		title,
		ctrlEnter,
		sync,
		temporary = false,
		sandbox = false,
		admin = false,
		actions,
	}: {
		conversation: Pick<ai.Conversation, 'id' | 'model' | 'reasoning'> &
			Partial<Pick<ai.Conversation, 'allowedTools' | 'grants' | 'tainted'>> & { messages: ai.Message[] };
		models: ai.Models;
		title: string;
		ctrlEnter?: boolean;
		/** The sync store with the conversation, unless it is temporary */
		sync?: SyncStore;
		/** Nothing is saved: the messages only exist here, and the server forgets each response once it is sent */
		temporary?: boolean;
		/** Whether the conversation has a sandbox for files and commands */
		sandbox?: boolean;
		/** Lets the user send system messages and view the system prompt */
		admin?: boolean;
		/** Shown in the header of temporary conversations */
		actions?: Snippet;
	} = $props();

	const view = $state<ChatState>(chatState(conversation, models));

	const chat = new Chat(conversation.id, view, {
		temporary,
		sync,
		onerror: error => toast('error', error),
		change: update,
		begin: viewTransition,
		onspoken: id => voice.addTurn(id),
	});

	let renaming = $state(false),
		container = $state<HTMLDivElement>();

	const generating = $derived(isGenerating(view.messages));
	const visible = $derived(view.messages.filter(message => message.role != 'tool'));
	const results = $derived(toolResults(view.messages));

	/** Messages before this one are replaced by its summary for the model */
	const summaryIndex = $derived(visible.findLastIndex(message => message.role == 'summary' && message.status == 'done'));

	/** The last message that can be retried */
	const lastReply = $derived(visible.findLastIndex(message => message.role != 'summary'));

	const compactable = $derived(isCompactable(view.messages));

	function isNearBottom(): boolean {
		if (!container) return true;
		return container.scrollHeight - container.scrollTop - container.clientHeight < 100;
	}

	function scrollToBottom(): void {
		container?.scrollTo({ top: container.scrollHeight });
	}

	function update(change: () => void): void {
		const stick = isNearBottom();
		change();
		if (stick) void tick().then(scrollToBottom);
	}

	$effect(() => chat.watch());

	$effect(() => void tick().then(scrollToBottom));

	/** Reads replies aloud in conversation mode */
	$effect(() => voice.followMessages(view.messages));

	/** Changes whenever what the model would see changes, except while it is responding */
	const contextKey = $derived(generating ? undefined : `${view.model}/${view.reasoning}/${view.messages.length}`);

	const compact = (instructions?: string) => chat.compact(instructions);

	/** Set once the user agreed to discard a temporary conversation */
	let discarding = false;

	beforeNavigate(navigation => {
		if (!temporary || !view.messages.length || discarding) return;
		navigation.cancel();
		const destination = navigation.to?.url;
		if (navigation.type == 'leave' || !destination) return;

		void confirm(text('ai.temporary.discard_confirm'), { confirmText: text('ai.temporary.discard'), danger: true }).then(confirmed => {
			if (!confirmed) return;
			discarding = true;
			void goto(destination);
		});
	});

	/** Deletes a temporary conversation's sandbox once it is closed */
	$effect(() => () => {
		if (!temporary || !sandbox) return;
		chat.end();
	});
</script>

{#snippet contextMeter()}
	<ContextMeter
		load={query => chat.context(query)}
		refresh={contextKey}
		models={models.models}
		{admin}
		oncompact={compactable ? compact : undefined}
	/>
{/snippet}

<div class={['conversation', temporary && !view.messages.length && 'empty']}>
	<div class="header">
		<BackLink />
		{#if temporary}
			<div class="title icon-text">
				{#if view.messages.length}
					<Icon i="ghost" />
					<span>{text('ai.temporary.title')}</span>
				{/if}
			</div>
			{#if view.messages.length}
				{@render contextMeter()}
			{/if}
			{#if sandbox && view.messages.length}
				<SandboxFiles conversationId={conversation.id} />
			{/if}
			<ConversationPermissions id={conversation.id} bind:allowedTools={view.allowedTools} bind:grants={view.grants} />
			{@render actions?.()}
		{:else}
			<div class="title">
				{#if renaming}
					<InlineEdit
						value={title}
						schema={ai.ConversationInit.shape.title}
						commit={value => renameConversation(sync!, conversation.id, value)}
						close={() => (renaming = false)}
					/>
				{:else}
					<span>{title || text('ai.untitled')}</span>
				{/if}
			</div>
			{#if view.tainted}
				<span class="tainted subtle" title={text('ai.tainted')} aria-label={text('ai.tainted')}>
					<Icon i="eye-slash" --size="14px" />
				</span>
			{/if}
			{#if view.messages.length}
				{@render contextMeter()}
			{/if}
			{#if sandbox}
				<SandboxFiles conversationId={conversation.id} />
			{/if}
			<ConversationPermissions
				id={conversation.id}
				bind:allowedTools={view.allowedTools}
				bind:grants={view.grants}
				onchange={() => chat.savePermissions()}
			/>
			<ConversationMenu
				sync={sync!}
				id={conversation.id}
				tainted={view.tainted}
				onrename={() => (renaming = true)}
				showToggle="always"
			/>
		{/if}
	</div>

	<div class="messages" bind:this={container}>
		<div class="column">
			{#if temporary && !view.messages.length}
				<div class="empty">
					<h2>{text('ai.temporary.title')}</h2>
					<p class="subtle">{text('ai.temporary.description')}</p>
					<div class="anonymous">
						<input type="checkbox" id="ai-temporary-anonymous" bind:checked={view.anonymous} />
						<label for="ai-temporary-anonymous" class="checkbox">
							{#if view.anonymous}<Icon i="check" --size="1.3em" />{/if}
						</label>
						<label for="ai-temporary-anonymous">{text('ai.temporary.anonymous')}</label>
					</div>
				</div>
			{/if}
			{#each visible as message, index (message.id)}
				{#if message.role == 'summary'}
					<CompactionSummary {message} onretry={index == visible.length - 1 && compactable ? () => compact() : undefined} />
				{:else}
					<ChatMessage
						{message}
						unsent={view.unsent.includes(message.id)}
						{ctrlEnter}
						{results}
						decisions={view.decisions}
						grants={view.grants}
						replaced={index < summaryIndex}
						onretry={index == lastReply && !generating ? () => chat.retry() : undefined}
						onedit={(message.role == 'user' || (message.role == 'system' && admin)) &&
						!generating &&
						!view.unsent.includes(message.id)
							? content => chat.edit(message.id, content)
							: undefined}
						ondecide={generating ? undefined : (call, decision, approved) => void chat.decide(call, decision, approved)}
					/>
				{/if}
			{/each}
		</div>
	</div>

	<div class="footer">
		<Composer
			{generating}
			models={models.models}
			{ctrlEnter}
			{admin}
			bind:model={view.model}
			bind:reasoning={view.reasoning}
			onsend={(content, options) => chat.send(content, options)}
			onstop={() => chat.stop()}
			onattach={sandbox ? (file, path, onProgress, signal) => attach(conversation.id, file, path, onProgress, signal) : undefined}
			onoptions={temporary ? undefined : () => chat.saveOptions()}
		/>
	</div>
</div>

<style>
	.conversation {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
	}

	.header {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 1em;
		padding: 0.75em 1em;

		.title {
			flex: 1;
			min-width: 10em;
			font-weight: bold;
			overflow: hidden;
			text-overflow: ellipsis;
			white-space: nowrap;
		}
	}

	.messages {
		flex: 1;
		padding: 1em;
		overflow-y: auto;
	}

	.column {
		display: flex;
		flex-direction: column;
		gap: 1.5em;
		max-width: 50em;
		margin: 0 auto;
	}

	.empty {
		text-align: center;
	}

	.anonymous {
		display: inline-flex;
		align-items: center;
		gap: 0.5em;
	}

	.footer {
		display: flex;
		justify-content: center;
		padding: 1em;
	}

	.conversation.empty {
		.messages {
			flex: 0 0 auto;
			margin-top: auto;
		}

		.footer {
			margin-bottom: auto;
		}
	}
</style>
