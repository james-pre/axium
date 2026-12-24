<script lang="ts">
	import { text } from '@axium/client';
	import { Icon } from '@axium/client/components';
	import { syncedObjects } from '@axium/client/reactive';
	import { toast } from '@axium/client/toast';
	import { createNote } from '@axium/notes/client/sync';
	import { Note } from '@axium/notes/components';

	const { data } = $props();

	const synced = syncedObjects(data.sync, 'notes');

	/** The order from when the page was opened, so notes don't move while they are being changed */
	const order = synced.current.toSorted((a, b) => +b.modified - +a.modified).map(note => note.id);

	/** Pinned notes, then new ones, then the rest */
	const notes = $derived(
		synced.current.toSorted((a, b) => +b.pinned - +a.pinned || order.indexOf(a.id) - order.indexOf(b.id) || +b.created - +a.created)
	);
</script>

<svelte:head>
	<title>{text('app_name.notes')}</title>
</svelte:head>

<div id="notes-main">
	<button
		id="create-note"
		class="icon-text mobile-float-right"
		onclick={() => createNote(data.sync, data.session.userId).catch(error => toast('error', error))}
	>
		<Icon i="plus" />
		<span>{text('notes.new')}</span>
	</button>
	{#if !notes.length}
		<p class="subtle empty"><i>{text('notes.no_notes')}</i></p>
	{/if}
	<div class="lists-container">
		{#each notes as note (note.id)}
			<Note {note} sync={data.sync} user={data.session.user} />
		{/each}
	</div>
</div>

<style>
	#notes-main {
		padding: 2em;
		inset: 0;
		display: flex;
		flex-direction: column;
		gap: 1em;

		p.empty {
			text-align: center;
		}
	}

	.lists-container {
		display: grid;
		display: grid-lanes;
		grid-template-columns: repeat(auto-fill, minmax(400px, 1fr));
		gap: 1em;
	}

	#create-note {
		width: fit-content;
	}

	@media (width < 700px) {
		#notes-main {
			padding: 1em;
			padding-bottom: 5em;
			align-content: center;
		}

		.lists-container {
			display: flex;
			flex-direction: column;
			gap: 1em;
			align-content: center;
		}
	}
</style>
