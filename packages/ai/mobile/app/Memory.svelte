<script lang="ts">
	import { onMemoryUpdates } from '@axium/ai/client/live';
	import type { Node } from '@axium/ai/memory';
	import { fetchAPI } from '@axium/client/requests';
	import FloatingButton from '@axium/mobile/components/FloatingButton';
	import ProgressRing from '@axium/mobile/components/ProgressRing';
	import comment from '@axium/mobile/icons/message';
	import pen from '@axium/mobile/icons/pen';
	import plus from '@axium/mobile/icons/plus';
	import trash from '@axium/mobile/icons/trash';
	import { attempt, confirmAction, errorMessage, showMenu, toast } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { Template } from '@nativescript-community/svelte-native/components';
	import { Utils, type ListView } from '@nativescript/core';
	import { onDestroy } from 'svelte';
	import { relativeToDate } from 'utilium/format';
	import { deleteMemory, loadMemory, memory } from './memory.svelte';
	import { openScreen } from './screens.svelte';
	import { findConversation, store } from './store.svelte';

	const { userId }: { userId: string } = $props();

	let loading = $state(false),
		starting = $state(false),
		error = $state<string | null>(null);

	const { list, updates } = $derived(memory);
	const isEnabled = $derived(store.setup?.preferences.tools.memory ?? true);
	const isUpdating = $derived(starting || !!updates?.running);

	type Entry = { kind: 'intro' } | { kind: 'memory'; node: Node };

	const entries = $derived<Entry[]>([{ kind: 'intro' }, ...(list?.memories ?? []).map(node => ({ kind: 'memory' as const, node }))]);

	async function load(): Promise<void> {
		loading = true;
		error = null;
		try {
			await loadMemory(userId);
		} catch (thrown) {
			error = errorMessage(thrown);
			if (list) toast(error);
		} finally {
			loading = false;
		}
	}

	async function startUpdate(): Promise<void> {
		starting = true;
		try {
			memory.updates = await fetchAPI('POST', 'users/:id/ai/memory_updates', {}, userId);
		} catch (thrown) {
			starting = false;
			throw thrown;
		}
	}

	const schedule = $derived.by(() => {
		if (!updates) return '';
		if (updates.frequency == 'off') return text('ai.memory_updates.off');
		const frequency = text(`ai.memory_updates.frequency.${updates.frequency}`);
		return updates.next ? text('ai.memory_updates.schedule', { frequency, next: relativeToDate(updates.next) }) : frequency;
	});

	const changes = $derived(
		updates?.changes
			? text('ai.memory_updates.changes', {
					added: updates.changes.added.length,
					updated: updates.changes.updated.length,
					deleted: updates.changes.deleted.length,
				})
			: ''
	);

	function details({ source, modified }: Node): string {
		return [text(`ai.memory.source.${source}`), modified.toLocaleDateString(undefined, { dateStyle: 'medium' })].join('   ');
	}

	function openMenu({ id, conversationId }: Node): Promise<void> {
		return showMenu(
			{ header: id },
			{ icon: pen, text: text('ai.memory.edit'), action: () => openScreen({ kind: 'memory', id }) },
			!!conversationId &&
				!!findConversation(conversationId) && {
					icon: comment,
					text: text('ai.memory.from_conversation'),
					action: () => openScreen({ kind: 'chat', id: conversationId }),
				},
			{
				icon: trash,
				text: text('ai.memory.delete'),
				danger: true,
				async action() {
					if (await confirmAction(text('ai.memory.delete_confirm', { id }), text('ai.memory.delete')))
						await deleteMemory(userId, id);
				},
			}
		);
	}

	function setup(listView: ListView): void {
		const view = listView.android as android.widget.ListView;
		view.setClipToPadding(false);
		view.setPadding(0, 0, 0, Utils.layout.toDevicePixels(96));
	}

	onDestroy(
		onMemoryUpdates(status => {
			const isFinished = !!memory.updates?.running && !status.running;
			memory.updates = status;
			starting = false;
			if (isFinished) void load();
		})
	);
	void load();
</script>

<gridLayout>
	{#if list && updates}
		<pullToRefresh refreshing={loading} onrefresh={load}>
			<listView
				items={entries}
				separatorColor="transparent"
				itemTemplateSelector={(entry: Entry) => entry.kind}
				onloaded={event => setup(event.object as ListView)}
			>
				<Template key="intro">
					{#snippet children()}
						<stackLayout class="intro">
							<label class="subtle" text={text('ai.memory.description')} textWrap />
							{#if !isEnabled}
								<label class="warning" text={text('ai.memory.disabled')} textWrap />
							{/if}
							{#if updates.enabled}
								<stackLayout class="card updates">
									<label class="name" text={text('ai.memory_updates.title')} />
									<label class="subtle" text={schedule} textWrap />
									<label
										class="subtle"
										text={updates.ran
											? text('ai.memory_updates.last', { when: relativeToDate(updates.ran) })
											: text('ai.memory_updates.never_ran')}
										textWrap
									/>
									{#if updates.ran && changes}
										<label class="subtle" text={changes} textWrap />
									{/if}
									{#if updates.summary}
										<label class="summary" text={updates.summary} textWrap />
									{/if}
									<stackLayout orientation="horizontal" marginTop={12}>
										<button
											class="secondary update"
											text={text(isUpdating ? 'ai.memory_updates.running' : 'ai.memory_updates.run')}
											isEnabled={!isUpdating && isEnabled}
											opacity={isUpdating || !isEnabled ? 0.5 : 1}
											ontap={() => attempt(startUpdate)}
										/>
										{#if isUpdating}
											<ProgressRing size={20} verticalAlignment="middle" marginLeft={16} />
										{/if}
									</stackLayout>
								</stackLayout>
							{/if}
							{#if !list.memories.length}
								<label class="subtle list-message" text={text('ai.memory.empty')} textWrap />
							{/if}
						</stackLayout>
					{/snippet}
				</Template>
				<Template key="memory">
					{#snippet children({ item })}
						{const { node } = $derived(item as Extract<Entry, { kind: 'memory' }>)}
						<stackLayout
							class="memory"
							ontap={() => openScreen({ kind: 'memory', id: node.id })}
							onlongPress={() => attempt(() => openMenu(node))}
						>
							<label class="name" text={node.id} />
							<label text={node.description} textWrap />
							<label class="subtle details" text={details(node)} />
						</stackLayout>
					{/snippet}
				</Template>
			</listView>
		</pullToRefresh>
		{#if list.memories.length < list.limit}
			<FloatingButton icon={plus} accessibilityLabel={text('ai.memory.add')} ontap={() => openScreen({ kind: 'memory', id: null })} />
		{/if}
	{:else if error}
		<stackLayout class="list-message" verticalAlignment="top">
			<label class="error" text={error} textWrap />
			<button class="secondary" text={text('mobile.gate.try_again')} horizontalAlignment="center" marginTop={16} ontap={load} />
		</stackLayout>
	{:else}
		<activityIndicator busy verticalAlignment="top" marginTop={32} />
	{/if}
</gridLayout>

<style>
	.intro {
		padding: 4 0 8 0;
	}

	.intro > Label {
		margin: 0 20;
	}

	.warning {
		margin-top: 8;
		font-size: 14;
		color: var(--fg-warning);
	}

	.updates {
		margin-top: 16;
	}

	.name {
		font-weight: bold;
		color: var(--fg-strong);
		margin-bottom: 4;
	}

	.summary {
		margin-top: 8;
		font-size: 14;
	}

	.update {
		padding: 8 16;
		font-size: 14;
	}

	.memory {
		padding: 12 20;
	}

	.details {
		margin-top: 4;
		font-size: 13;
	}
</style>
