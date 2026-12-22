<script lang="ts">
	import type { AccountInfo } from '@axium/mobile/account';
	import IconButton from '@axium/mobile/components/IconButton';
	import Overlay from '@axium/mobile/components/Overlay';
	import ellipsis from '@axium/mobile/icons/ellipsis-vertical';
	import { attempt, focusField, onBack } from '@axium/mobile/ui';
	import type { Note } from '@axium/notes/common';
	import { text } from '@james-pre/locales';
	import { onDestroy } from 'svelte';
	import { noteMenu } from './menu';
	import { deleteNote, store, updateNote } from './store.svelte';

	const {
		note,
		account,
		isNew = false,
		onclose,
		...rest
	}: {
		note: Note;
		account: AccountInfo;
		/** Whether the note was just created, so closing it while empty deletes it */
		isNew?: boolean;
		onclose(): void;
		[key: string]: unknown;
	} = $props();

	let title = $state(note.title),
		content = $state(note.content ?? ''),
		savedTitle = note.title,
		savedContent = note.content ?? '';

	let timeout: ReturnType<typeof setTimeout> | undefined;

	/** Saves the drafts a moment after the user stops typing. */
	$effect(() => {
		if (title == savedTitle && content == savedContent) return;
		clearTimeout(timeout);
		timeout = setTimeout(() => void attempt(save), 700);
	});

	async function save(): Promise<void> {
		if (title == savedTitle && content == savedContent) return;
		if (!store.notes.some(other => other.id == note.id)) return;
		await updateNote(note, { title, content: content || null });
		savedTitle = title;
		savedContent = content;
	}

	/** Saves the drafts and closes the editor, discarding a new note that was left empty. */
	async function close(): Promise<void> {
		clearTimeout(timeout);
		await attempt(save);
		if (isNew && !title.trim() && !content.trim()) await attempt(() => deleteNote(note));
		onclose();
	}

	onDestroy(
		onBack(() => {
			void close();
			return true;
		})
	);
	onDestroy(() => {
		clearTimeout(timeout);
		void attempt(save);
	});
</script>

<Overlay onclose={close} {...rest}>
	{#snippet actions()}
		<IconButton icon={ellipsis} label={text('mobile.more')} ontap={() => noteMenu(note, account)} />
	{/snippet}

	<gridLayout rows="auto, *">
		<textField
			row="0"
			class="plain title"
			bind:text={title}
			hint={text('notes.title_placeholder')}
			onloaded={isNew ? focusField : undefined}
		/>
		<textView row="1" class="plain content" bind:text={content} hint={text('notes.content_placeholder')} />
	</gridLayout>
</Overlay>

<style>
	.title {
		font-size: 20;
		font-weight: bold;
		padding: 8 20;
	}

	.content {
		font-size: 16;
		padding: 4 20 20 20;
	}
</style>
