<script lang="ts">
	import { Chat, chatState, isCompactable, isGenerating, type ChatState, type SendOptions } from '@axium/ai/client/chat';
	import * as ai from '@axium/ai/common';
	import Icon from '@axium/mobile/components/Icon';
	import IconButton from '@axium/mobile/components/IconButton';
	import Overlay from '@axium/mobile/components/Overlay';
	import ProgressRing from '@axium/mobile/components/ProgressRing';
	import chartPie from '@axium/mobile/icons/chart-pie';
	import compress from '@axium/mobile/icons/compress';
	import ellipsis from '@axium/mobile/icons/ellipsis-vertical';
	import eyeSlash from '@axium/mobile/icons/eye-slash';
	import folderOpen from '@axium/mobile/icons/folder-open';
	import ghost from '@axium/mobile/icons/ghost';
	import shieldCheck from '@axium/mobile/icons/shield-check';
	import { confirmAction, errorMessage, showMenu, toast } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { AccessibilityRole } from '@nativescript/core';
	import { onDestroy, untrack } from 'svelte';
	import Composer from './Composer.svelte';
	import ContextPanel from './ContextPanel.svelte';
	import { conversationActions } from './conversationMenu';
	import FilesPanel from './FilesPanel.svelte';
	import Messages from './Messages.svelte';
	import PermissionsPanel from './PermissionsPanel.svelte';
	import { saveConversation, savedConversation } from './saved';
	import { closeOnBack } from './screens.svelte';
	import { createConversation, findConversation, store } from './store.svelte';
	import TextPanel from './TextPanel.svelte';
	import voice from './voice.svelte';

	const {
		id,
		onclose,
		...rest
	}: {
		/** The conversation to open, or nothing to start one */
		id: string | null;
		onclose(): void;
		[key: string]: unknown;
	} = $props();

	const emptyModels: Pick<ai.Models, 'models' | 'roles'> = {
		models: [],
		roles: { chat: [], assistant: [], coding: [], stt: [], tts: [] },
	};

	/** The state of a new conversation, with the options the user prefers */
	function newState(): ChatState {
		const { models, roles } = store.setup?.models ?? emptyModels;
		const { preferences } = store.setup ?? {};
		const usable = models.filter(ai.isUsable);
		const model = usable.find(model => model.id == preferences?.model) ?? ai.resolveRole(usable, roles, 'chat');
		const reasoning = ai.preferredReasoning(preferences?.reasoning ?? 'default', model);
		return chatState({ model: model?.id, reasoning, messages: [] }, { models, roles });
	}

	const saved = id ? savedConversation(id) : null;

	const view = $state<ChatState>(saved ? chatState(saved, store.setup?.models ?? emptyModels) : newState());

	let isTemporary = $state(false),
		chat = $state.raw<Chat | null>(null),
		loadError = $state<string | null>(null),
		/** Whether the messages came from the server, rather than only the device */
		isLoaded = $state(!id),
		editing = $state.raw<ai.Message | null>(null),
		usage = $state.raw<ai.ContextUsage>(),
		panel = $state.raw<'context' | 'files' | 'permissions' | { message: ai.Message } | null>(null),
		messages = $state.raw<{ scrollToEnd(): void }>();

	const conversation = $derived(chat && !isTemporary ? findConversation(chat.id) : undefined);
	const generating = $derived(isGenerating(view.messages));
	const compactable = $derived(isCompactable(view.messages));
	const isEmpty = $derived(!view.messages.length);
	const hasSandbox = $derived(!!store.setup?.sandbox);
	const allowed = $derived([...new Set([...view.allowedTools, ...Object.keys(view.grants)])]);
	const title = $derived(
		isTemporary ? (isEmpty ? '' : text('ai.temporary.title')) : chat ? conversation?.title || text('ai.untitled') : ''
	);

	let stopWatching: (() => void) | undefined;

	function start(conversationId: string, temporary: boolean): Chat {
		const started = new Chat(conversationId, view, {
			temporary,
			onerror: error => toast(errorMessage(error)),
			onspoken: messageId => voice.addTurn(messageId),
		});
		stopWatching = started.watch();
		chat = started;
		return started;
	}

	let starting: Promise<Chat> | undefined;

	/** The chat, after making a conversation for it when this is a new one */
	function ensureChat(): Promise<Chat> {
		if (chat) return Promise.resolve(chat);
		if (isTemporary) return Promise.resolve(start(crypto.randomUUID(), true));
		starting ??= createConversation(view.model, view.reasoning)
			.then(created => start(created.id, false))
			.finally(() => (starting = undefined));
		return starting;
	}

	async function load(existing: Chat): Promise<void> {
		loadError = null;
		try {
			await existing.load();
			const current = findConversation(existing.id);
			if (current) Object.assign(view, { model: current.model ?? view.model, reasoning: current.reasoning });
			isLoaded = true;
		} catch (error) {
			loadError = errorMessage(error);
		}
	}

	if (id) void load(start(id, false));

	let wasSaved = false;

	/** Closes the chat once its conversation is deleted, here or on another device. */
	$effect(() => {
		if (conversation) wasSaved = true;
		else if (wasSaved) onclose();
	});

	/** Keeps the finished messages for reading offline. */
	$effect(() => {
		if (!conversation || !isLoaded || generating || isEmpty) return;
		void view.messages.length;
		const { model, reasoning, allowedTools, grants, tainted, messages } = $state.snapshot(view);
		saveConversation({ ...$state.snapshot(conversation), model: model || null, reasoning, allowedTools, grants, tainted, messages });
	});

	/** Measures the context whenever what the model would see changes. */
	$effect(() => {
		void [view.model, view.reasoning, view.messages.length];
		if (!chat || generating || isEmpty || !isLoaded) return;
		let isCurrent = true;
		untrack(() => chat!.context({}))
			.then(measured => isCurrent && (usage = measured))
			.catch(() => {});
		return () => (isCurrent = false);
	});

	$effect(() => voice.followMessages(view.messages));

	async function send(content: string, options: SendOptions): Promise<void> {
		const target = await ensureChat().catch(error => {
			toast(errorMessage(error));
			throw error;
		});
		messages?.scrollToEnd();
		await target.send(content, options);
	}

	async function close(): Promise<void> {
		const isLost = isTemporary && !isEmpty;
		if (isLost && !(await confirmAction(text('ai.temporary.discard_confirm'), text('ai.temporary.discard')))) return;
		onclose();
	}

	const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 0 });
	const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });

	const fraction = $derived(usage?.used !== undefined && usage.limit ? usage.used / usage.limit : null);

	function openMenu(): Promise<void> {
		return showMenu(
			!!usage && { icon: chartPie, text: text('ai.context.title'), action: () => (panel = 'context') },
			hasSandbox && !!chat && { icon: folderOpen, text: text('ai.sandbox.files'), action: () => (panel = 'files') },
			!!allowed.length && { icon: shieldCheck, text: text('ai.permissions.title'), action: () => (panel = 'permissions') },
			compactable && { icon: compress, text: text('ai.compact.action'), action: () => chat?.compact() },
			...(conversation ? conversationActions(conversation) : [])
		);
	}

	onDestroy(closeOnBack(close));
	onDestroy(() => {
		stopWatching?.();
		if (hasSandbox) chat?.end();
		if (voice.state.speaking) voice.stopSpeaking();
	});
</script>

<gridLayout {...rest}>
	<Overlay {title} onclose={close}>
		{#snippet actions()}
			{#if view.tainted}
				<Icon
					icon={eyeSlash}
					size={16}
					class="subtle"
					margin="0 8"
					accessibilityLabel={text('ai.tainted')}
					verticalAlignment="middle"
				/>
			{/if}
			{#if usage?.used !== undefined && !isEmpty}
				<stackLayout
					orientation="horizontal"
					class="meter"
					accessible
					accessibilityRole={AccessibilityRole.Button}
					accessibilityLabel={text('ai.context.title')}
					ontap={() => (panel = 'context')}
				>
					<ProgressRing value={fraction ?? 0} size={18} verticalAlignment="middle" />
					<label
						class="subtle"
						text={fraction === null ? compact.format(usage.used) : percent.format(fraction)}
						verticalAlignment="middle"
						marginLeft={8}
					/>
				</stackLayout>
			{/if}
			{#if !chat}
				<stackLayout
					orientation="horizontal"
					class={isTemporary ? 'temporary active' : 'temporary'}
					verticalAlignment="middle"
					accessible
					accessibilityRole={AccessibilityRole.Button}
					accessibilityLabel={text('ai.temporary.toggle')}
					ontap={() => (isTemporary = !isTemporary)}
				>
					<Icon icon={ghost} size={16} verticalAlignment="middle" />
					<label text={text('ai.temporary.toggle')} fontSize={14} marginLeft={8} verticalAlignment="middle" />
				</stackLayout>
			{:else if !isTemporary || !isEmpty}
				<IconButton icon={ellipsis} label={text('mobile.more')} ontap={openMenu} />
			{/if}
		{/snippet}

		<gridLayout rows="*, auto">
			{#if !isEmpty && chat}
				<Messages
					row="0"
					{view}
					{chat}
					isAdmin={!!store.setup?.isAdmin}
					{compactable}
					{generating}
					onselect={message => (panel = { message })}
					onedit={message => (editing = message)}
					bind:this={messages}
				/>
			{:else if loadError}
				<stackLayout row="0" class="list-message" verticalAlignment="top">
					<label class="error" text={loadError} textWrap />
					<button
						class="secondary"
						text={text('mobile.gate.try_again')}
						horizontalAlignment="center"
						marginTop={16}
						ontap={() => load(chat!)}
					/>
				</stackLayout>
			{:else if !isLoaded}
				<activityIndicator row="0" busy verticalAlignment="top" marginTop={32} />
			{:else}
				<stackLayout row="0" class="empty" verticalAlignment="middle">
					<label class="title" text={text(isTemporary ? 'ai.temporary.title' : 'ai.empty')} textWrap />
					{#if isTemporary}
						<label class="subtle" text={text('ai.temporary.description')} textWrap marginTop={8} />
						<stackLayout orientation="horizontal" horizontalAlignment="center" marginTop={16}>
							<label text={text('ai.temporary.anonymous')} verticalAlignment="middle" marginRight={12} />
							<switch checked={view.anonymous} oncheckedChange={event => (view.anonymous = event.object.checked)} />
						</stackLayout>
					{/if}
				</stackLayout>
			{/if}

			<Composer
				row="1"
				bind:model={view.model}
				bind:reasoning={view.reasoning}
				{editing}
				{generating}
				isNew={!id && isEmpty}
				onsend={send}
				onstop={() => chat?.stop()}
				onedit={(message, content) => chat!.edit(message.id, content)}
				oncanceledit={() => (editing = null)}
				onoptions={() => chat?.saveOptions()}
				conversationId={hasSandbox ? async () => (await ensureChat()).id : undefined}
			/>
		</gridLayout>
	</Overlay>

	{#if panel == 'context' && chat && usage}
		<ContextPanel {chat} initial={usage} {compactable} onclose={() => (panel = null)} />
	{:else if panel == 'files' && chat}
		<FilesPanel conversationId={chat.id} onclose={() => (panel = null)} />
	{:else if panel == 'permissions' && chat}
		<PermissionsPanel {chat} keys={allowed} onclose={() => (panel = null)} />
	{:else if panel && typeof panel == 'object'}
		<TextPanel message={panel.message} onclose={() => (panel = null)} />
	{/if}
</gridLayout>

<style>
	.meter {
		padding: 10 8;
	}

	.temporary {
		padding: 6 14;
		margin-right: 8;
		border-radius: 16;
		border-width: 1;
		border-color: var(--border-accent-color);
	}

	.temporary.active {
		background-color: var(--bg-accent);
	}

	.empty {
		padding: 24;
		text-align: center;
	}
</style>
