<script lang="ts">
	import type { AccountInfo } from '@axium/mobile/account';
	import SyncIndicator from '@axium/mobile/components/SyncIndicator';
	import UserPicture from '@axium/mobile/components/UserPicture';
	import { syncWhileOpen } from '@axium/mobile/sync';
	import { errorMessage } from '@axium/mobile/ui';
	import type { Note } from '@axium/notes/common';
	import { text } from '@james-pre/locales';
	import { onDestroy } from 'svelte';
	import { noteSync } from './sync';

	const { account }: { account: AccountInfo } = $props();

	const sync = noteSync(account);

	let notes = $state.raw<Note[]>([]),
		loading = $state(false),
		error = $state<string | null>(null);

	const sorted = $derived([...notes].sort((first, second) => +second.pinned - +first.pinned || +second.modified - +first.modified));

	function showNotes(): void {
		notes = sync.get('notes');
	}

	/** Brings the notes up to date, keeping the saved ones when that fails, such as offline. */
	async function load(): Promise<void> {
		loading = true;
		error = null;
		try {
			await sync.pull();
			showNotes();
		} catch (thrown) {
			error = errorMessage(thrown);
		} finally {
			loading = false;
		}
	}

	onDestroy(sync.onChange(showNotes));
	onDestroy(syncWhileOpen(sync));
	showNotes();
	void load();
</script>

<gridLayout rows="auto, *" class="Notes">
	<gridLayout rows="auto" columns="*, auto, auto" row="0" class="header">
		<label col="0" class="app-title" text={text('app_name.notes')} verticalAlignment="middle" />
		<SyncIndicator col="1" store={sync} refresh={load} />
		<UserPicture col="2" user={{ id: account.userId, name: account.name }} size={34} verticalAlignment="middle" />
	</gridLayout>

	<gridLayout row="1">
		<pullToRefresh refreshing={loading} onrefresh={load}>
			<scrollView>
				<stackLayout class="rows">
					{#each sorted as note (note.id)}
						<stackLayout class="card">
							<label text={note.title || text('notes.title_placeholder')} class="note-title" textWrap />
							{#if note.content}
								<label text={note.content} class="subtle note-content" textWrap />
							{/if}
						</stackLayout>
					{/each}
				</stackLayout>
			</scrollView>
		</pullToRefresh>

		{#if !sync.ready && !error}
			<activityIndicator busy verticalAlignment="top" marginTop={32} />
		{:else if !sync.ready}
			<label class="error message" text={error ?? ''} textWrap verticalAlignment="top" />
		{:else if !sorted.length}
			<label class="subtle message" text={text('notes.no_notes')} textWrap verticalAlignment="top" />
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
		padding-bottom: 24;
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
</style>
