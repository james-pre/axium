<script lang="ts">
	import { fetchAPI, text } from '@axium/client';
	import { Icon } from '@axium/client/components';
	import { syncObjects } from '@axium/client/reactive';
	import { toast } from '@axium/client/toast';
	import { Note } from '@axium/notes/components';

	const { data } = $props();

	let notes = $state(data.notes);
	$effect(() => {
		notes.sort((a, b) => +b.pinned - +a.pinned);
	});

	const onfocusout = syncObjects(notes, { type: 'notes' });
</script>

<svelte:window {onfocusout} />

<svelte:head>
	<title>{text('app_name.notes')}</title>
</svelte:head>

<div id="notes-main">
	<button
		id="create-note"
		class="icon-text mobile-float-right"
		onclick={async () => {
			try {
				const result = await fetchAPI('PUT', 'users/:id/notes', { title: '' }, data.session.userId);
				notes.unshift(result);
			} catch (e) {
				toast('error', e);
			}
		}}
	>
		<Icon i="plus" />
		<span>{text('notes.new')}</span>
	</button>
	{#if !notes.length}
		<p class="subtle empty"><i>{text('notes.no_notes')}</i></p>
	{/if}
	<div class="lists-container">
		{#each notes as note}
			<Note {note} bind:notes user={data.session?.user} />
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
