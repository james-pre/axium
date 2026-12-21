<script lang="ts">
	import type { AccountInfo } from '@axium/mobile/account';
	import Icon from '@axium/mobile/components/Icon';
	import SyncIndicator from '@axium/mobile/components/SyncIndicator';
	import UserPicture from '@axium/mobile/components/UserPicture';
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
		opened = $state<{ note: Note; isNew: boolean } | null>(null);

	const sorted = $derived([...store.notes].sort((first, second) => +second.pinned - +first.pinned || +second.modified - +first.modified));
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

	function edit(note: Note, isNew = false): void {
		opened = { note, isNew };
	}

	async function newNote(): Promise<void> {
		edit(await createNote(account.userId), true);
	}

	onDestroy(openNotes(account));
	onDestroy(syncWhileOpen(sync));
	void load();
</script>

<gridLayout rows="auto, *" class="Notes">
	<gridLayout rows="auto" columns="*, auto, auto" row="0" class="header">
		<label col="0" class="app-title" text={text('app_name.notes')} verticalAlignment="middle" />
		<SyncIndicator col="1" store={sync} refresh={load} />
		<UserPicture col="2" user={{ id: account.userId, name: account.name }} size={34} verticalAlignment="middle" />
	</gridLayout>

	<gridLayout row="1" rows="*">
		<pullToRefresh row="0" refreshing={loading} onrefresh={load}>
			<scrollView>
				<stackLayout class="rows">
					{#snippet noteCard(note: Note)}
						<gridLayout
							class="card"
							columns="*, auto"
							ontap={() => edit(note)}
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

		{#if !sync.ready && !error}
			<activityIndicator row="0" busy verticalAlignment="top" marginTop={32} />
		{:else if !sync.ready}
			<label row="0" class="error message" text={error ?? ''} textWrap verticalAlignment="top" />
		{:else if !sorted.length}
			<label row="0" class="subtle message" text={text('notes.no_notes')} textWrap verticalAlignment="top" />
		{/if}

		<gridLayout row="0" class="fab" horizontalAlignment="right" verticalAlignment="bottom" ontap={() => attempt(newNote)}>
			<Icon icon={plus} size={24} class="accent" horizontalAlignment="center" verticalAlignment="middle" />
		</gridLayout>

		{#if opened}
			<NoteEditor row="0" note={opened.note} isNew={opened.isNew} {account} onclose={() => (opened = null)} />
		{/if}
	</gridLayout>
</gridLayout>

<style>
	.header {
		padding: 12 16 4 20;
	}

	.app-title {
		font-size: 24;
		color: var(--fg-strong);
	}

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

	.message {
		padding: 32 24;
		text-align: center;
	}

	.fab {
		width: 60;
		height: 60;
		border-radius: 18;
		margin: 24;
		background-color: var(--bg-alt);
		border-width: 1;
		border-color: var(--border-accent-color);
	}
</style>
