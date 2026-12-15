<script lang="ts">
	import Icon from '@axium/mobile/components/Icon';
	import alignLeft from '@axium/mobile/icons/align-left';
	import check from '@axium/mobile/icons/check';
	import calendar from '@axium/mobile/icons/regular/calendar';
	import { attempt } from '@axium/mobile/ui';
	import type { Task } from '@axium/tasks/common';
	import { text } from '@james-pre/locales';
	import type { EventData, TextField, TextView } from '@nativescript/core';
	import { onDestroy } from 'svelte';
	import DueChip from './DueChip.svelte';
	import { chooseDue, clearDue } from './due';
	import { deleteTask, updateTask, type TaskChanges } from './store.svelte';

	const {
		task,
		isNew = false,
		ondone,
		...rest
	}: {
		task: Task;
		/** Whether the task was just created, so that closing it empty deletes it */
		isNew?: boolean;
		ondone(): void;
		[key: string]: unknown;
	} = $props();

	let summary = $state(task.summary ?? ''),
		description = $state(task.description ?? ''),
		showDescription = $state(!!task.description),
		focusDescription = false;

	function focus(event: EventData): void {
		const field = event.object as TextField | TextView;
		setTimeout(() => {
			field.focus();
			field.android?.setSelection(field.text?.length ?? 0);
		});
	}

	function addDescription(): void {
		focusDescription = true;
		showDescription = true;
	}

	/** Saves the drafts, or deletes a new task that was left empty */
	async function save(): Promise<void> {
		if (isNew && !summary.trim() && !description.trim() && !task.due) return await deleteTask(task);

		const changes: TaskChanges = {};
		if (summary.trim() != (task.summary ?? '')) changes.summary = summary.trim();
		if ((description.trim() || null) != (task.description ?? null)) changes.description = description.trim() || null;
		if (Object.keys(changes).length) await updateTask(task, changes);
	}

	onDestroy(() => void attempt(save));
</script>

<stackLayout class="TaskEditor" {...rest}>
	<textField
		class="summary plain"
		bind:text={summary}
		hint={text('tasks.mobile.title_hint')}
		returnKeyType="done"
		onreturnPress={ondone}
		onloaded={focus}
	/>

	{#if showDescription}
		<textView
			class="description plain"
			bind:text={description}
			hint={text('tasks.mobile.details_hint')}
			onloaded={event => focusDescription && focus(event)}
		/>
	{/if}

	{#if task.due}
		<DueChip {task} ontap={() => attempt(() => chooseDue(task))} onclear={() => attempt(() => clearDue(task))} />
	{/if}

	<gridLayout rows="auto" columns="auto, auto, *, auto" class="actions">
		<gridLayout col="0" class="action" ontap={addDescription}>
			<Icon icon={alignLeft} size={18} class={showDescription ? 'accent' : ''} />
		</gridLayout>
		<gridLayout col="1" class="action" ontap={() => attempt(() => chooseDue(task))}>
			<Icon icon={calendar} size={18} class={task.due ? 'accent' : ''} />
		</gridLayout>
		<gridLayout col="3" class="action" ontap={ondone}>
			<Icon icon={check} size={18} class="accent" />
		</gridLayout>
	</gridLayout>
</stackLayout>

<style>
	.summary {
		font-size: 17;
		padding: 8 0;
	}

	.description {
		font-size: 15;
		padding: 4 0;
	}

	.actions {
		margin-top: 4;
	}

	.action {
		padding: 8 16 8 0;
	}
</style>
