<script lang="ts">
	import Icon from '@axium/mobile/components/Icon';
	import alignLeft from '@axium/mobile/icons/align-left';
	import check from '@axium/mobile/icons/check';
	import calendar from '@axium/mobile/icons/regular/calendar';
	import { attempt, focusField } from '@axium/mobile/ui';
	import { deleteTask, updateTask, type TaskChanges } from '@axium/tasks/client/sync';
	import type { Task } from '@axium/tasks/common';
	import { text } from '@james-pre/locales';
	import { onDestroy } from 'svelte';
	import DueChip from './DueChip.svelte';
	import { chooseDue } from './due';
	import { sync } from './store.svelte';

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

	function addDescription(): void {
		focusDescription = true;
		showDescription = true;
	}

	/** Saves the drafts, or deletes a new task that was left empty */
	async function save(): Promise<void> {
		if (isNew && !summary.trim() && !description.trim() && !task.due) return await deleteTask(sync, task);

		const changes: TaskChanges = {};
		if (summary.trim() != (task.summary ?? '')) changes.summary = summary.trim();
		if ((description.trim() || null) != (task.description ?? null)) changes.description = description.trim() || null;
		if (Object.keys(changes).length) await updateTask(sync, task, changes);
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
		onloaded={focusField}
	/>

	{#if showDescription}
		<textView
			class="description plain"
			bind:text={description}
			hint={text('tasks.mobile.details_hint')}
			onloaded={event => focusDescription && focusField(event)}
		/>
	{/if}

	{#if task.due}
		<DueChip
			{task}
			ontap={() => attempt(() => chooseDue(task))}
			onclear={() => attempt(() => updateTask(sync, task, { due: null, dueAllDay: true }))}
		/>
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
