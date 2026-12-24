<script lang="ts">
	import { page } from '$app/state';
	import { preferences, text } from '@axium/client';
	import { contextMenu, type ContextMenuItem } from '@axium/client/attachments';
	import { AccessControlDialog, FormDialog, Icon, Popover } from '@axium/client/components';
	import { copy } from '@axium/client/web';
	import type { SyncStore } from '@axium/client/sync';
	import { toast, toastStatus } from '@axium/client/toast';
	import { addTask, deleteList, deleteTask, listAction, updateList, updateTask, type TaskChanges } from '@axium/tasks/client/sync';
	import {
		allDayDue,
		buildTaskTree,
		dueDate,
		formatDue,
		isOverdue,
		TasksPreferences,
		type Task,
		type TaskList,
		type TaskTreeNode,
	} from '@axium/tasks/common';
	import type { WithRequired } from 'utilium';
	import { download } from 'utilium/dom';

	const {
		list,
		sync,
		pageMode = false,
	}: {
		list: TaskList;
		/** Has the list, and gets changes to it */
		sync: SyncStore;
		/** Whether the list is the only thing on the page */
		pageMode?: boolean;
	} = $props();

	const { user } = page.data.session || {};

	const tasks = $derived(list.tasks ?? []);

	let open = $state(false);

	async function loadPreferences(userId: string): Promise<TasksPreferences> {
		try {
			return await preferences.get(userId, 'tasks');
		} catch (error) {
			console.warn('Could not load task preferences:', error);
			return TasksPreferences.parse({});
		}
	}

	const { show_completed_subtasks } = user ? await loadPreferences(user.id) : {};
	const showCompletedInline = show_completed_subtasks == 'inline';

	const tree = $derived(buildTaskTree(tasks));

	const completed: TaskTreeNode[] = $derived(tree.filter(node => node.all == 'completed'));

	function exportTask(task: Task): string {
		const children = tasks
			.filter(t => t.parentId === task.id)
			.map(exportTask)
			.map(str => '\n\t' + str)
			.join('');

		return `[${task.completed ? 'x' : ' '}] ${task.summary}` + children;
	}

	const timeZone = Temporal.Now.timeZoneId();

	let dueDialog = $state<HTMLDialogElement>(),
		dueTask = $state<Task>();

	function editDue(task: Task) {
		dueTask = task;
		dueDialog!.showModal();
	}

	function update(task: Task, changes: TaskChanges): Promise<void> {
		return updateTask(sync, task, changes).catch(error => toast('error', error));
	}

	function add(init: TaskChanges): Promise<unknown> {
		return addTask(sync, list.id, init).catch(error => toast('error', error));
	}

	/** The due date dialog's values for a task */
	function dueFields(task?: Task): { date: string; time: string } {
		if (!task?.due) return { date: '', time: '' };
		const date = dueDate(task, timeZone)!.toString();
		if (task.dueAllDay) return { date, time: '' };
		const time = task.due.toTemporalInstant().toZonedDateTimeISO(timeZone).toPlainTime().toString({ smallestUnit: 'minute' });
		return { date, time };
	}

	async function submitDue(data: Record<string, FormDataEntryValue>) {
		if (!dueTask) return;
		const date = Temporal.PlainDate.from(String(data.date));
		const time = String(data.time ?? '');
		if (!time) return await update(dueTask, { due: allDayDue(date), dueAllDay: true });
		const at = date.toZonedDateTime({ timeZone, plainTime: Temporal.PlainTime.from(time) });
		await update(dueTask, { due: new Date(at.epochMilliseconds), dueAllDay: false });
	}

	function taskActions(task: Task): WithRequired<ContextMenuItem, 'i'>[] {
		const actions: WithRequired<ContextMenuItem, 'i'>[] = [
			task.due
				? { i: 'regular/calendar-xmark', text: text('tasks.due.clear'), action: () => update(task, { due: null, dueAllDay: true }) }
				: { i: 'regular/calendar', text: text('tasks.due.set'), action: () => editDue(task) },
			{
				i: 'arrow-turn-down-right',
				text: text('tasks.add_subtask'),
				action: () => add({ summary: '', parentId: task.id }),
			},
			{
				i: 'trash',
				text: text('generic.delete'),
				action: () => toastStatus(deleteTask(sync, task), text('tasks.toast_task_deleted')),
			},
		];
		if (user?.preferences?.debug)
			actions.push({ i: 'hashtag', text: text('tasks.copy_id'), action: () => copy('text/plain', task.id) });
		return actions;
	}

	let acl = $state<HTMLDialogElement>();
</script>

{#snippet task_checkbox(node: TaskTreeNode, isMirror: boolean = false)}
	{const task = $derived(node.task),
		directCompletion = $derived(node.subtasks.length ? node.subtasks.filter(s => s.task.completed).length / node.subtasks.length : 0)}

	<span
		class="task-checkbox"
		class:has-progress={node.subtasks.length && node.completion}
		class:mirror-marker={isMirror}
		style:--completion="{node.completion * 100}%"
		style:--direct-completion="{directCompletion * 100}%"
	>
		{#if isMirror}
			<Icon i="regular/circle{task.completed ? '-check' : ''}" --size="1.25em" />
		{:else}
			<label for="task-completed#{task.id}" style:cursor="pointer" style:display="contents">
				<Icon i="regular/circle{task.completed ? '-check' : ''}" --size="1.25em" />
			</label>
			<input
				type="checkbox"
				name="completed"
				checked={task.completed}
				id="task-completed#{task.id}"
				style:display="none"
				oninput={e => update(task, { completed: e.currentTarget.checked })}
			/>
		{/if}
	</span>
{/snippet}

{#snippet task_tree(node: TaskTreeNode, depth: number = 0, isCompletedMirror: boolean = false)}
	{const task = $derived(node.task),
		actions = $derived(taskActions(task))}
	<div class="task" style:margin-left="{depth * 1.75}em" {@attach contextMenu(...actions)}>
		{@render task_checkbox(node, !showCompletedInline && isCompletedMirror != task.completed)}
		<textarea
			name="summary"
			class="editable-text"
			rows="1"
			maxlength="100"
			value={task.summary}
			onkeydown={e => {
				if (e.key == 'Enter' && !e.isComposing) e.preventDefault();
			}}
			oninput={e => update(task, { summary: e.currentTarget.value.replaceAll('\n', ' ') })}></textarea>
		{#if task.due}
			<button class={['due', isOverdue(task, timeZone) && 'overdue']} onclick={() => editDue(task)}>
				<Icon i="regular/calendar" --size="0.9em" />
				<span>{formatDue(task, timeZone)}</span>
			</button>
		{:else}
			<span></span>
		{/if}
		<Popover showToggle="hover">
			{#each actions as item}
				<div class="menu-item" onclick={item.action}>
					<Icon i={item.i} />
					<span>{item.text}</span>
				</div>
			{/each}
		</Popover>
	</div>
	{#each node.subtasks as sub (sub.task.id)}
		{#if sub.all != (isCompletedMirror ? 'pending' : 'completed')}
			{@render task_tree(sub, depth + 1, isCompletedMirror)}
		{/if}
	{/each}
	{const completedSubs = $derived(node.subtasks.filter(sub => sub.all == 'completed'))}
	{#if showCompletedInline && completedSubs.length}
		{#snippet inside()}
			{#each completedSubs as sub (sub.task.id)}
				{@render task_tree(sub, depth + 1, isCompletedMirror)}
			{/each}
		{/snippet}
		{#if node.all == 'completed'}
			{@render inside()}
		{:else}
			<details>
				<summary style:margin-left="{depth * 1.75 + 1}em" class="completed-subtasks subtle">
					{text('tasks.completed_heading', { count: completedSubs.length })}
				</summary>
				{@render inside()}
			</details>
		{/if}
	{/if}
{/snippet}

<div class="task-list">
	<div class="task-list-header">
		<input
			type="text"
			value={list.name}
			maxlength="50"
			class="editable-text"
			oninput={e => {
				const name = e.currentTarget.value;
				if (name) updateList(sync, list.id, { name }).catch(error => toast('error', error));
			}}
		/>
		<Popover>
			<div class="menu-item" onclick={() => toastStatus(deleteList(sync, list.id), text('tasks.toast_list_deleted'))}>
				<Icon i="trash" />
				<span>{text('generic.delete')}</span>
			</div>
			<div
				class="menu-item"
				onclick={() =>
					download(
						list.name + '.txt',
						tasks
							.filter(task => !task.parentId)
							.map(exportTask)
							.join('\n')
					)}
			>
				<Icon i="regular/file-export" />
				<span>{text('tasks.export_list')}</span>
			</div>
			<div
				class="menu-item"
				onclick={() => {
					acl!.showModal();
					acl!.click();
				}}
			>
				<Icon i="user-group" />
				<span>{text('tasks.share_list')}</span>
			</div>
			{#if tasks.some(t => t.completed)}
				<div
					class="menu-item"
					onclick={() => toastStatus(listAction(sync, { ...list, tasks }, 'mark_all_pending'), text('tasks.toast_all_pending'))}
				>
					<Icon i="regular/circle" />
					<span>{text('tasks.mark_all_pending')}</span>
				</div>
				<div
					class="menu-item"
					onclick={() =>
						toastStatus(listAction(sync, { ...list, tasks }, 'delete_completed'), text('tasks.toast_delete_completed'))}
				>
					<Icon i="regular/trash-can-check" />
					<span>{text('tasks.delete_completed')}</span>
				</div>
			{/if}
			<div class="menu-item" onclick={() => copy('text/plain', `${location.origin}/tasks/${list.id}`)}>
				<Icon i="link-horizontal" />
				<span>{text('tasks.copy_link')}</span>
			</div>
			{#if !pageMode}
				<div class="menu-item" onclick={() => window.open(`/tasks/${list.id}`)}>
					<Icon i="arrow-up-right-from-square" />
					<span>{text('tasks.open_new_tab')}</span>
				</div>
			{/if}
			{#if user?.preferences?.debug}
				<div class="menu-item" onclick={() => copy('text/plain', list.id)}>
					<Icon i="hashtag" --size="14px" />
					<span>{text('tasks.copy_id')}</span>
				</div>
			{/if}
		</Popover>
		<AccessControlDialog bind:dialog={acl} item={list} itemType="task_lists" {user} />
	</div>
	<div>
		<button class="icon-text" onclick={() => add({ summary: '' })}>
			<Icon i="regular/circle-plus" />
			<span>{text('tasks.new_task')}</span>
		</button>
	</div>

	{#each tree.filter(node => node.all != 'completed') as node (node.task.id)}
		{@render task_tree(node)}
	{:else}
		<i class="subtle">{text('tasks.pending_empty')}</i>
	{/each}

	{#if completed.length || (!showCompletedInline && tasks.some(t => t.completed))}
		<details bind:open>
			<summary>
				{text('tasks.completed_heading', {
					count: (showCompletedInline ? completed : tasks.filter(t => t.completed)).length,
				})}
			</summary>
			{#if showCompletedInline}
				{#each completed as node (node.task.id)}
					{@render task_tree(node)}
				{/each}
			{:else}
				{#each tree.filter(node => node.all != 'pending') as node (node.task.id)}
					{@render task_tree(node, 0, true)}
				{/each}
			{/if}
		</details>
	{/if}
</div>

<FormDialog bind:dialog={dueDialog} submit={submitDue} submitText={text('tasks.due.set')}>
	{const fields = dueFields(dueTask)}
	<div>
		<label for="due-date">{text('tasks.due.date')}</label>
		<input id="due-date" name="date" type="date" value={fields.date} required />
	</div>
	<div>
		<label for="due-time">{text('tasks.due.time')} <span class="subtle">{text('tasks.due.time_hint')}</span></label>
		<input id="due-time" name="time" type="time" value={fields.time} />
	</div>
</FormDialog>

<style>
	.due {
		display: inline-flex;
		align-items: center;
		gap: 0.4em;
		padding: 0.1em 0.6em;
		border-radius: 1em;
		font-size: 0.85em;
		white-space: nowrap;

		&.overdue {
			color: var(--fg-error);
			border-color: currentColor;
		}
	}

	.editable-text {
		background: none;
		border: none;
	}

	.task {
		display: grid;
		grid-template-columns: 1.25em 1fr auto 2em;
		align-items: center;
		gap: 0.5em;

		.task-checkbox {
			display: flex;
			align-items: center;
			justify-content: center;
			position: relative;
			border-radius: 50%;

			&.mirror-marker {
				opacity: 69%;
			}

			&.has-progress::before {
				content: '';
				position: absolute;
				inset: 2px;
				border-radius: 50%;
				background: conic-gradient(
					var(--fg-strong) 0% var(--completion),
					var(--fg-accent) 0% var(--direct-completion),
					transparent 0% 100%
				);
				opacity: 0.65;
				z-index: 0;
				pointer-events: none;
			}
		}

		textarea {
			padding: 0.125em 0.25em;
			width: 100%;
			field-sizing: content;
			resize: none;
			min-height: 1lh;
			max-height: 40lh;
		}
	}

	.task-list {
		display: flex;
		flex-direction: column;
		gap: 0.5em;
		border-radius: 1em;
		padding: 1em;
		border: 1px solid var(--bg-accent);
		background-color: var(--bg-alt);
	}

	.task-list-header {
		display: flex;
		justify-content: space-between;
		align-items: center;

		input {
			font-size: 1.5em;
			font-weight: bold;
			padding: 0;
		}
	}

	summary {
		margin-bottom: 0.5em;
	}

	summary:not(.completed-subtasks) {
		font-weight: bold;
	}
</style>
