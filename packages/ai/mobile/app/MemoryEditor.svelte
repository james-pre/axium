<script lang="ts">
	import { Id, suggestId } from '@axium/ai/memory';
	import Field from '@axium/mobile/components/Field';
	import IconButton from '@axium/mobile/components/IconButton';
	import Overlay from '@axium/mobile/components/Overlay';
	import trash from '@axium/mobile/icons/trash';
	import { attempt, confirmAction, focusField } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { onDestroy, untrack } from 'svelte';
	import { deleteMemory, memory, saveMemory } from './memory.svelte';
	import { closeOnBack } from './screens.svelte';

	const {
		userId,
		id: existingId,
		onclose,
		...rest
	}: {
		userId: string;
		/** The memory to change, or nothing to add one */
		id: string | null;
		onclose(): void;
		[key: string]: unknown;
	} = $props();

	const existing = memory.list?.memories.find(({ id }) => id == existingId);

	let id = $state(existing?.id ?? ''),
		description = $state(existing?.description ?? ''),
		content = $state(existing?.content ?? ''),
		saving = $state(false);

	/** The last suggested ID, which is replaced until the user writes their own */
	let suggested = '';

	$effect(() => {
		const suggestion = suggestId(description);
		if (existing || untrack(() => id) != suggested) return;
		id = suggested = suggestion;
	});

	const isIdValid = $derived(Id.safeParse(id).success);
	const canSave = $derived(isIdValid && !!description.trim() && !saving);
	const isChanged = $derived(
		id != (existing?.id ?? '') || description != (existing?.description ?? '') || content != (existing?.content ?? '')
	);

	async function save(): Promise<void> {
		if (!canSave) return;
		saving = true;
		try {
			await saveMemory(userId, { id, description: description.trim(), content: content.trim() }, existing?.id ?? null);
			onclose();
		} finally {
			saving = false;
		}
	}

	async function close(): Promise<void> {
		if (isChanged && !(await confirmAction(text('mobile.discard_edits'), text('mobile.discard')))) return;
		onclose();
	}

	async function remove(id: string): Promise<void> {
		if (!(await confirmAction(text('ai.memory.delete_confirm', { id }), text('ai.memory.delete')))) return;
		await deleteMemory(userId, id);
		onclose();
	}

	onDestroy(closeOnBack(close));
</script>

<Overlay title={text(existing ? 'ai.memory.edit' : 'ai.memory.title')} onclose={close} {...rest}>
	{#snippet actions()}
		{#if existing}
			<IconButton icon={trash} class="danger" label={text('ai.memory.delete')} ontap={() => remove(existing.id)} />
		{/if}
		<button
			class="save"
			text={text(existing ? 'ai.memory.save' : 'ai.memory.add')}
			isEnabled={canSave}
			opacity={canSave ? 1 : 0.5}
			verticalAlignment="middle"
			ontap={() => attempt(save)}
		/>
	{/snippet}
	<gridLayout rows="auto, auto, auto, *" class="form">
		<Field
			row="0"
			bind:value={description}
			label={text('ai.memory.description_placeholder')}
			maxLength={200}
			onloaded={existing ? undefined : focusField}
		/>
		<Field row="1" bind:value={id} label={text('ai.add.id')} autocapitalizationType="none" />
		<label
			row="2"
			class="error"
			text={text('ai.memory.id_invalid')}
			textWrap
			fontSize={14}
			visibility={id && !isIdValid ? 'visible' : 'collapse'}
			marginBottom={8}
		/>
		<textView row="3" bind:text={content} hint={text('ai.memory.content_placeholder')} maxLength={memory.list?.maxLength} />
	</gridLayout>
</Overlay>

<style>
	.form {
		padding: 8 16 16 16;
	}

	.save {
		padding: 8 16;
		margin: 0 8;
	}
</style>
