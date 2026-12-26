<!--
	@component
	A conversation's messages as a list of small rows, which stays at its end while the end is in view.
-->

<script lang="ts" module>
	import { SvelteSet } from 'svelte/reactivity';

	/** IDs of messages whose reasoning or summary the user opened */
	const opened = new SvelteSet<string>();

	function toggle(id: string): void {
		if (!opened.delete(id)) opened.add(id);
	}
</script>

<script lang="ts">
	import { latestReasoning, toolResults, tokensFreed, type Chat, type ChatState } from '@axium/ai/client/chat';
	import { linkedPath } from '@axium/ai/client/sandbox';
	import type { Message } from '@axium/ai/common';
	import Icon from '@axium/mobile/components/Icon';
	import IconButton from '@axium/mobile/components/IconButton';
	import MarkdownBlock from '@axium/mobile/components/MarkdownBlock';
	import ProgressBar from '@axium/mobile/components/ProgressBar';
	import arrowDown from '@axium/mobile/icons/arrow-down';
	import arrowRotateRight from '@axium/mobile/icons/arrow-rotate-right';
	import chevronDown from '@axium/mobile/icons/chevron-down';
	import chevronUp from '@axium/mobile/icons/chevron-up';
	import compress from '@axium/mobile/icons/compress';
	import copy from '@axium/mobile/icons/copy';
	import ellipsis from '@axium/mobile/icons/ellipsis';
	import server from '@axium/mobile/icons/server';
	import stop from '@axium/mobile/icons/stop';
	import volume from '@axium/mobile/icons/volume-high';
	import { parseMarkdown, type Block } from '@axium/mobile/markdown';
	import { attempt, copyText } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { Template } from '@nativescript-community/svelte-native/components';
	import { AccessibilityRole, Utils, type ListView } from '@nativescript/core';
	import { onDestroy, untrack } from 'svelte';
	import { bytes } from 'utilium/format';
	import { fileMenu, iconForFile, openChatLink } from './files';
	import { messageMenu, toggleSpeech } from './messageMenu';
	import RemoteImage from './RemoteImage.svelte';
	import { RowBuilder, type Row } from './rows.svelte';
	import ToolRow from './ToolRow.svelte';
	import voice from './voice.svelte';

	const {
		view,
		chat,
		isAdmin,
		compactable,
		generating,
		onselect,
		onedit,
		...rest
	}: {
		view: ChatState;
		chat: Chat;
		isAdmin: boolean;
		/** Whether the conversation can be summarized */
		compactable: boolean;
		generating: boolean;
		/** Shows a message's text so parts of it can be copied */
		onselect(message: Message): void;
		onedit(message: Message): void;
		[key: string]: unknown;
	} = $props();

	/** How often rows are updated while text streams in */
	const updateInterval = Temporal.Duration.from({ milliseconds: 60 });

	/** How far from the end still counts as being there, in device-independent pixels */
	const endTolerance = 48;

	const builder = new RowBuilder();

	let rows = $state.raw<Row[]>([]),
		isAtEnd = $state(true);

	const results = $derived(toolResults(view.messages));

	const numbers = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });

	let list: android.widget.ListView | undefined;

	function updateRows(): void {
		const updated = builder.build(view.messages.filter(message => message.role != 'tool'));
		if (updated.length != rows.length || updated.some((row, i) => row != rows[i])) rows = updated;
		if (isAtEnd) setTimeout(scrollToEnd);
	}

	let pending: ReturnType<typeof setTimeout> | undefined;

	$effect(() => {
		for (const { id, content, reasoning, status, toolCalls, role, compaction } of view.messages)
			void [id, content, reasoning, status, toolCalls, role, compaction];

		if (pending) return;
		untrack(updateRows);
		pending = setTimeout(() => {
			pending = undefined;
			updateRows();
		}, updateInterval.total('milliseconds'));
	});

	onDestroy(() => clearTimeout(pending));

	/** How much of the list is below what is shown, or nothing when that is more than one row */
	function hiddenBelow(): number | null {
		if (!list?.getChildCount()) return 0;
		if (list.getLastVisiblePosition() < list.getCount() - 1) return null;
		return list.getChildAt(list.getChildCount() - 1).getBottom() - (list.getHeight() - list.getPaddingBottom());
	}

	export function scrollToEnd(): void {
		if (!list) return;
		isAtEnd = true;
		if (hiddenBelow() === null) list.setSelection(list.getCount() - 1);
		list.post(
			new java.lang.Runnable({
				run() {
					const hidden = hiddenBelow();
					if (hidden && hidden > 0) list?.scrollListBy(hidden);
				},
			})
		);
	}

	function setup(listView: ListView): void {
		list = listView.android as android.widget.ListView;
		const { SCROLL_STATE_IDLE } = android.widget.AbsListView.OnScrollListener;
		let isScrolling = false;

		list.setOnScrollListener(
			new android.widget.AbsListView.OnScrollListener({
				onScroll() {
					if (!isScrolling) return;
					const hidden = hiddenBelow();
					isAtEnd = hidden !== null && hidden <= Utils.layout.toDevicePixels(endTolerance);
				},
				onScrollStateChanged(_view, state) {
					isScrolling = state != SCROLL_STATE_IDLE;
				},
			})
		);
		list.setClipToPadding(false);
		list.setPadding(0, Utils.layout.toDevicePixels(8), 0, Utils.layout.toDevicePixels(16));
		list.setSelector(new android.graphics.drawable.ColorDrawable(android.graphics.Color.TRANSPARENT));
		scrollToEnd();
	}

	function openMenu(row: Row): void {
		const { message, isRetryable } = row;
		const canEdit =
			!generating && !view.unsent.includes(message.id) && (message.role == 'user' || (message.role == 'system' && isAdmin));
		void attempt(() =>
			messageMenu(message, {
				onselect,
				onedit: canEdit ? onedit : undefined,
				onretry: isRetryable ? () => void chat.retry() : undefined,
			})
		);
	}
</script>

{#snippet markdown(block: Block, conversationId: string)}
	<MarkdownBlock {block} onlink={href => openChatLink(conversationId, href)}>
		{#snippet image({ href, text })}
			{#if linkedPath(href)}
				<RemoteImage {conversationId} source={href} description={text} />
			{:else}
				<label class="image-link" text={text || href} textWrap ontap={() => openChatLink(conversationId, href)} />
			{/if}
		{/snippet}
	</MarkdownBlock>
{/snippet}

<gridLayout {...rest}>
	<listView
		items={rows}
		itemTemplateSelector={(row: Row) => row.kind}
		separatorColor="transparent"
		onloaded={event => setup(event.object as ListView)}
		onlayoutChanged={() => isAtEnd && setTimeout(scrollToEnd)}
	>
		<Template key="sent">
			{#snippet children({ item })}
				{const row = $derived(item as Row)}
				{const message = $derived(row.message)}
				{const isSystem = $derived(message.role == 'system')}
				<stackLayout
					class="row"
					opacity={row.isReplaced ? 0.6 : 1}
					horizontalAlignment={isSystem ? 'center' : 'right'}
					onlongPress={() => openMenu(row)}
				>
					{#if isSystem}
						<stackLayout orientation="horizontal" horizontalAlignment="center" class="subtle sender">
							<Icon icon={server} size={12} verticalAlignment="middle" />
							<label text={text('ai.system_message.label')} />
						</stackLayout>
					{/if}
					{#each message.attachments ?? [] as file (file.path)}
						<gridLayout
							columns="auto, auto, auto"
							class="attachment"
							horizontalAlignment="right"
							ontap={() => attempt(() => fileMenu(message.conversationId, file.path))}
						>
							<Icon col="0" icon={iconForFile(file.path)} size={14} verticalAlignment="middle" />
							<label col="1" class="attachment-name" text={file.name} maxLines={1} />
							<label col="2" class="subtle attachment-size" text={bytes(file.size)} />
						</gridLayout>
					{/each}
					{#if message.content}
						<label class={isSystem ? 'bubble system' : 'bubble'} text={message.content} textWrap />
					{/if}
					{#if view.unsent.includes(message.id)}
						<label class="subtle unsent" text={text('ai.unsent')} horizontalAlignment="right" />
					{/if}
				</stackLayout>
			{/snippet}
		</Template>

		<Template key="reasoning">
			{#snippet children({ item })}
				{const row = $derived(item as Row)}
				{const { message } = $derived(row)}
				{const isOpen = $derived(opened.has(message.id))}
				{const isThinking = $derived(message.status == 'pending' && !message.content)}
				<stackLayout class="row reply" opacity={row.isReplaced ? 0.6 : 1}>
					<gridLayout columns="auto, *, auto" class="reasoning-bar" ontap={() => toggle(message.id)}>
						<label col="0" class="subtle" text={text(isThinking ? 'ai.thinking' : 'ai.reasoning')} />
						<label col="1" class="subtle latest" text={isOpen ? '' : (latestReasoning(message.reasoning) ?? '')} maxLines={1} />
						<Icon col="2" icon={isOpen ? chevronUp : chevronDown} size={12} class="subtle" verticalAlignment="middle" />
					</gridLayout>
					{#if isOpen}
						<label class="reasoning-text" text={message.reasoning ?? ''} textWrap onlongPress={() => onselect(message)} />
					{/if}
				</stackLayout>
			{/snippet}
		</Template>

		<Template key="block">
			{#snippet children({ item })}
				{const row = $derived(item as Row)}
				<gridLayout class="reply" opacity={row.isReplaced ? 0.6 : 1} onlongPress={() => openMenu(row)}>
					{@render markdown(row.block!, row.message.conversationId)}
				</gridLayout>
			{/snippet}
		</Template>

		<Template key="thinking">
			{#snippet children()}
				<label class="row reply subtle" text={text('ai.thinking')} />
			{/snippet}
		</Template>

		<Template key="tool">
			{#snippet children({ item })}
				{const row = $derived(item as Row)}
				{const call = $derived(row.call!)}
				<gridLayout class="reply" opacity={row.isReplaced ? 0.6 : 1}>
					<ToolRow
						{call}
						result={results.get(call.id)}
						decision={view.decisions[call.id]}
						grants={view.grants}
						ondecide={(decision, approved) => !generating && void chat.decide(call, decision, approved)}
					/>
				</gridLayout>
			{/snippet}
		</Template>

		<Template key="error">
			{#snippet children({ item })}
				{const row = $derived(item as Row)}
				<label class="row reply error" text={text('ai.error', { error: row.message.error ?? '' })} textWrap />
			{/snippet}
		</Template>

		<Template key="actions">
			{#snippet children({ item })}
				{const row = $derived(item as Row)}
				{const message = $derived(row.message)}
				{const isSpeaking = $derived(voice.state.speaking == message.id)}
				<gridLayout columns="auto" class="actions">
					<stackLayout orientation="horizontal">
						{#if message.content}
							<IconButton
								icon={copy}
								size={15}
								class="subtle"
								label={text('mobile.forms.copy')}
								ontap={() => copyText(message.content)}
							/>
						{/if}
						{#if message.content && voice.state.available.speech}
							<IconButton
								icon={isSpeaking ? stop : volume}
								size={15}
								class="subtle"
								label={text(isSpeaking ? 'ai.voice.stop_speaking' : 'ai.voice.speak')}
								ontap={() => toggleSpeech(message)}
							/>
						{/if}
						{#if row.isRetryable}
							<IconButton
								icon={arrowRotateRight}
								size={15}
								class="subtle"
								label={text('ai.retry')}
								ontap={() => chat.retry()}
							/>
						{/if}
						{#if message.content}
							<IconButton icon={ellipsis} size={15} class="subtle" label={text('mobile.more')} ontap={() => openMenu(row)} />
						{/if}
						{#if message.status == 'cancelled'}
							<label class="subtle speed" text={text('ai.stopped')} verticalAlignment="middle" />
						{:else if message.usage?.generationSpeed}
							<label
								class="subtle speed"
								text={text('ai.speed', { speed: message.usage.generationSpeed.toFixed(1) })}
								verticalAlignment="middle"
							/>
						{/if}
					</stackLayout>
				</gridLayout>
			{/snippet}
		</Template>

		<Template key="summary">
			{#snippet children({ item })}
				{const row = $derived(item as Row)}
				{const { message } = $derived(row)}
				{const isOpen = $derived(opened.has(message.id))}
				{const freed = $derived(tokensFreed(message))}
				<stackLayout class="row reply summary">
					{#if message.status == 'pending'}
						<stackLayout orientation="horizontal" class="subtle">
							<Icon icon={compress} size={13} verticalAlignment="middle" marginRight={8} />
							<label text={text('ai.compact.running')} />
						</stackLayout>
						<ProgressBar marginTop={10} />
					{:else if message.status == 'done'}
						<gridLayout columns="auto, *, auto, auto" ontap={() => toggle(message.id)}>
							<Icon col="0" icon={compress} size={13} class="subtle" verticalAlignment="middle" marginRight={8} />
							<label
								col="1"
								class="subtle"
								text={text(message.compaction?.automatic ? 'ai.compact.automatic' : 'ai.compact.done')}
								textWrap
							/>
							<label
								col="2"
								class="subtle"
								text={freed ? text('ai.compact.freed', { tokens: numbers.format(freed) }) : ''}
								margin="0 10"
							/>
							<Icon col="3" icon={isOpen ? chevronUp : chevronDown} size={12} class="subtle" verticalAlignment="middle" />
						</gridLayout>
						{#if isOpen}
							{#if message.compaction?.instructions}
								<label class="subtle" text={message.compaction.instructions} textWrap marginTop={8} />
							{/if}
							{#each parseMarkdown(message.content) as block}
								{@render markdown(block, message.conversationId)}
							{/each}
						{/if}
					{:else}
						{#if message.status == 'error'}
							<label class="error" text={text('ai.compact.failed', { error: message.error ?? '' })} textWrap />
						{:else}
							<label class="subtle" text={text('ai.compact.stopped')} />
						{/if}
						{#if compactable && row == rows.at(-1)}
							<button
								class="secondary retry"
								text={text('ai.compact.retry')}
								horizontalAlignment="left"
								ontap={() => chat.compact()}
							/>
						{/if}
					{/if}
				</stackLayout>
			{/snippet}
		</Template>
	</listView>

	{#if !isAtEnd}
		<gridLayout
			class="to-end"
			horizontalAlignment="center"
			verticalAlignment="bottom"
			accessible
			accessibilityRole={AccessibilityRole.Button}
			accessibilityLabel={text('ai.mobile.scroll_to_end')}
			ontap={scrollToEnd}
		>
			<Icon icon={arrowDown} size={16} horizontalAlignment="center" verticalAlignment="middle" />
		</gridLayout>
	{/if}
</gridLayout>

<style>
	.image-link {
		color: var(--fg-strong);
		text-decoration: underline;
	}

	.row {
		padding: 14 16 0 16;
	}

	.reply {
		padding-left: 20;
		padding-right: 20;
	}

	.sender {
		margin-bottom: 4;
	}

	.bubble {
		padding: 10 16;
		border-radius: 18;
		margin-left: 48;
		background-color: var(--bg-alt);
	}

	.unsent {
		margin: 4 8 0 0;
		font-size: 12;
	}

	.bubble.system {
		margin-left: 0;
		background-color: transparent;
		border-width: 1;
		border-color: var(--border-accent-color);
	}

	.attachment {
		margin: 0 0 6 48;
		padding: 6 12;
		border-radius: 10;
		background-color: var(--bg-alt);
	}

	.attachment-name {
		margin: 0 8;
		font-size: 14;
		max-width: 180;
	}

	.attachment-size {
		font-size: 12;
	}

	.reasoning-bar {
		padding: 4 0;
	}

	.latest {
		margin: 0 10;
	}

	.reasoning-text {
		padding: 4 0 4 14;
		border-left-width: 2;
		border-left-color: var(--bg-strong);
		font-size: 14;
		opacity: 0.8;
	}

	.actions {
		padding: 2 8 0 8;
	}

	.speed {
		margin-left: 8;
		font-size: 12;
	}

	.summary {
		padding-top: 18;
	}

	.to-end {
		width: 40;
		height: 40;
		margin-bottom: 8;
		border-radius: 20;
		border-width: 1;
		border-color: var(--border-accent-color);
		background-color: var(--bg-alt);
	}

	.retry {
		margin-top: 8;
		padding: 8 14;
		font-size: 14;
	}
</style>
