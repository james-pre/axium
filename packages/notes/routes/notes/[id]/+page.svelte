<script lang="ts">
	import { goto } from '$app/navigation';
	import { text } from '@axium/client';
	import { Icon } from '@axium/client/components';
	import { syncedObjects } from '@axium/client/reactive';
	import { Note } from '@axium/notes/components';

	const { data } = $props();

	const notes = syncedObjects(data.sync, 'notes');
	const note = $derived(notes.current.find(note => note.id == data.id));

	$effect(() => {
		if (!note) void goto('/notes');
	});

	let opener = $state.raw<Window | null>(window.opener);

	opener?.addEventListener('beforeunload', () => (opener = null));
	opener?.addEventListener('load', () => (opener = null));
	opener?.addEventListener('popstate', () => {
		opener = opener?.location.pathname == '/notes' ? window.opener : null;
	});
</script>

<svelte:head>
	<title>{note ? text('notes.note_title', { title: note.title }) : text('app_name.notes')}</title>
</svelte:head>

<div class="note-container">
	{#if opener}
		<div>
			<button
				class="icon-text"
				onclick={() => {
					opener?.focus();
					close();
				}}
			>
				<Icon i="arrow-left-from-bracket" />
				<span>{text('notes.back_to_main')}</span>
			</button>
		</div>
	{/if}

	{#if note}
		<Note {note} sync={data.sync} pageMode user={data.session?.user} />
	{/if}
</div>

<style>
	.note-container {
		display: flex;
		flex-direction: column;
		gap: 1em;
		padding: 1em;
		inset: 1em;
	}

	:global(.note-header [popover]) {
		right: 1em;
	}
</style>
