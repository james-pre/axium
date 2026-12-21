<script lang="ts">
	import type { AccountInfo } from '@axium/mobile/account';
	import AppHeader from '@axium/mobile/components/AppHeader';
	import FloatingButton from '@axium/mobile/components/FloatingButton';
	import Icon from '@axium/mobile/components/Icon';
	import plus from '@axium/mobile/icons/plus';
	import thumbtack from '@axium/mobile/icons/thumbtack';
	import { syncWhileOpen } from '@axium/mobile/sync';
	import { attempt, errorMessage } from '@axium/mobile/ui';
	import type { Note } from '@axium/notes/common';
	import { text } from '@james-pre/locales';
	import { onDestroy } from 'svelte';
	import { noteMenu } from './menu';
	import NoteEditor from './NoteEditor.svelte';
	import { createNote, openNotes, store } from './store.svelte';
	import { noteSync } from './sync';

	const { account }: { account: AccountInfo } = $props();

	const sync = noteSync(account);

	let loading = $state(false),
		error = $state<string | null>(null),
		opened = $state<{ id: string; isNew: boolean } | null>(null);

	const openedNote = $derived(opened && store.notes.find(note => note.id == opened!.id));
	const sorted = $derived(store.notes.toSorted((first, second) => +second.modified - +first.modified));
	const pinned = $derived(sorted.filter(note => note.pinned));
	const other = $derived(sorted.filter(note => !note.pinned));

	/** Brings the notes up to date, keeping the saved ones when that fails, such as offline. */
	async function load(): Promise<void> {
		loading = true;
		error = null;
		try {
			await sync.pull();
		} catch (thrown) {
			error = errorMessage(thrown);
		} finally {
			loading = false;
		}
	}

	async function newNote(): Promise<void> {
		const note = await createNote(account.userId);
		opened = { id: note.id, isNew: true };
	}

	onDestroy(openNotes(account));
	onDestroy(syncWhileOpen(sync));
	void load();
</script>

<gridLayout rows="auto, *" class="Notes">
	<AppHeader row="0" title={text('app_name.notes')} {account} {sync} refresh={load} />

	<gridLayout row="1" rows="*">
		<pullToRefresh row="0" refreshing={loading} onrefresh={load}>
			<scrollView>
				<stackLayout class="rows">
					{#snippet noteCard(note: Note)}
						<gridLayout
							class="card"
							columns="*, auto"
							ontap={() => (opened = { id: note.id, isNew: false })}
							onlongPress={() => attempt(() => noteMenu(note, account))}
						>
							<stackLayout col="0">
								<label text={note.title || text('notes.title_placeholder')} class="note-title" textWrap />
								{#if note.content}
									<label text={note.content} class="subtle note-content" textWrap maxLines={2} />
								{/if}
							</stackLayout>
							{#if note.pinned}
								<Icon col="1" icon={thumbtack} size={14} class="accent" verticalAlignment="top" />
							{/if}
						</gridLayout>
					{/snippet}

					{#if pinned.length}
						<label text={text('notes.pinned')} class="heading" />
						{#each pinned as note (note.id)}
							{@render noteCard(note)}
						{/each}
					{/if}
					{#if pinned.length && other.length}
						<label text={text('notes.other')} class="heading" />
					{/if}
					{#each other as note (note.id)}
						{@render noteCard(note)}
					{/each}
				</stackLayout>
			</scrollView>
		</pullToRefresh>

		{#if !store.ready && !error}
			<activityIndicator row="0" busy verticalAlignment="top" marginTop={32} />
		{:else if !store.ready}
			<label row="0" class="error list-message" text={error ?? ''} textWrap verticalAlignment="top" />
		{:else if !sorted.length}
			<label row="0" class="subtle list-message" text={text('notes.no_notes')} textWrap verticalAlignment="top" />
		{/if}

		<FloatingButton row="0" icon={plus} ontap={newNote} />

		{#if opened && openedNote}
			<NoteEditor row="0" note={openedNote} isNew={opened.isNew} {account} onclose={() => (opened = null)} />
		{/if}
	</gridLayout>
</gridLayout>

<style>
	.rows {
		padding-bottom: 96;
	}

	.note-title {
		font-weight: bold;
		color: var(--fg-strong);
	}

	.note-content {
		margin-top: 4;
	}
</style>
