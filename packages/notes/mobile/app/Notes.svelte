<script lang="ts">
	import type { AccountInfo } from '@axium/mobile/account';
	import AppHeader from '@axium/mobile/components/AppHeader';
	import FloatingButton from '@axium/mobile/components/FloatingButton';
	import Icon from '@axium/mobile/components/Icon';
	import LoadStatus from '@axium/mobile/components/LoadStatus';
	import plus from '@axium/mobile/icons/plus';
	import thumbtack from '@axium/mobile/icons/thumbtack';
	import { Loader } from '@axium/mobile/loader.svelte';
	import { readText } from '@axium/mobile/files';
	import { syncWhileOpen } from '@axium/mobile/sync';
	import type { SharedContent } from '@axium/mobile/sharing';
	import { attempt, toast } from '@axium/mobile/ui';
	import { createNote } from '@axium/notes/client/sync';
	import { NoteInit, type Note } from '@axium/notes/common';
	import { text } from '@james-pre/locales';
	import { onDestroy, untrack } from 'svelte';
	import { noteMenu } from './menu';
	import NoteEditor from './NoteEditor.svelte';
	import { requested } from './requests.svelte';
	import { openNotes, store } from './store.svelte';
	import { noteSync } from './sync';

	const { account }: { account: AccountInfo } = $props();

	const sync = noteSync(account);

	let opened = $state<{ id: string; isNew: boolean } | null>(null);

	const openedNote = $derived(opened && store.notes.find(note => note.id == opened!.id));
	const sorted = $derived(store.notes.toSorted((first, second) => +second.modified - +first.modified));
	const pinned = $derived(sorted.filter(note => note.pinned));
	const other = $derived(sorted.filter(note => !note.pinned));

	/** Brings the notes up to date, keeping the saved ones when that fails, such as offline. */
	const loader = new Loader(() => sync.pull());

	async function newNote(): Promise<void> {
		opened = { id: await createNote(sync, account.userId), isNew: true };
	}

	/** Makes a note from what another app shared. */
	async function addShared({ subject, text: written, files }: SharedContent): Promise<void> {
		const contents = await Promise.all(files.map(readText));
		const content = [written, ...contents].filter(Boolean).join('\n\n');
		const { title, content: contentSchema } = NoteInit.shape;
		const limit = contentSchema.unwrap().unwrap().maxLength!;
		if (content.length > limit) toast(text('notes.mobile.shortened', { count: limit }));
		const init = { title: (subject || files[0]?.name || '').slice(0, title.maxLength!), content: content.slice(0, limit) };
		opened = { id: await createNote(sync, account.userId, init), isNew: true };
	}

	/** Opens what a link, widget, shortcut or another app asked for, once there are notes. */
	$effect(() => {
		if (!store.ready) return;
		const { noteId, isNew, shared } = requested;
		if (!noteId && !isNew && !shared) return;
		Object.assign(requested, { noteId: null, isNew: false, shared: null });

		untrack(() => {
			if (noteId) opened = { id: noteId, isNew: false };
			if (isNew) void attempt(newNote);
			if (shared) void attempt(() => addShared(shared));
		});
	});

	onDestroy(openNotes(account));
	onDestroy(syncWhileOpen(sync));
	void loader.run();
</script>

<gridLayout rows="auto, *" class="Notes">
	<AppHeader row="0" title={text('app_name.notes')} {account} {sync} refresh={loader.run} />

	<gridLayout row="1" rows="*">
		<pullToRefresh row="0" refreshing={loader.loading} onrefresh={loader.run}>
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

		{#if !store.ready}
			<LoadStatus row="0" error={loader.error} onretry={loader.run} />
		{:else if !sorted.length}
			<label row="0" class="subtle list-message" text={text('notes.no_notes')} textWrap verticalAlignment="top" />
		{/if}

		<FloatingButton row="0" icon={plus} ontap={newNote} />

		{#if opened && openedNote}
			{#key opened.id}
				<NoteEditor row="0" note={openedNote} isNew={opened.isNew} {account} onclose={() => (opened = null)} />
			{/key}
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
