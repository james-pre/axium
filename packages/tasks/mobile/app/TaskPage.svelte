<script lang="ts">
	import Icon from '@axium/mobile/components/Icon';
	import alignLeft from '@axium/mobile/icons/align-left';
	import subtaskIcon from '@axium/mobile/icons/arrow-turn-down-right';
	import calendar from '@axium/mobile/icons/regular/calendar';
	import xmark from '@axium/mobile/icons/xmark';
	import clock from '@axium/mobile/icons/regular/clock';
	import { attempt, confirmAction, pickDate, pickTime, promptText, toast } from '@axium/mobile/ui';
	import { allDayDue, dueDate, isOverdue } from '@axium/tasks/common';
	import { text } from '@james-pre/locales';
	import { goBack, navigate } from '@nativescript-community/svelte-native';
	import { addTask, deleteTask, findTask, store, updateTask } from './store.svelte';
	import TaskItem from './TaskItem.svelte';
	import TaskPage from './TaskPage.svelte';

	const { taskId }: { taskId: string } = $props();

	const task = $derived(findTask(taskId));
	const list = $derived(task && store.lists.find(list => list.id == task.listId));
	const subtasks = $derived(list?.tasks.filter(other => other.parentId == taskId) ?? []);

	let summary = $state(findTask(taskId)?.summary ?? ''),
		description = $state(findTask(taskId)?.description ?? '');

	function save(changes: Parameters<typeof updateTask>[1]): void {
		if (!task) return;
		void attempt(() => updateTask(task, changes));
	}

	function saveSummary(): void {
		if (task && summary.trim() != (task.summary ?? '')) save({ summary: summary.trim() });
	}

	function saveDescription(): void {
		if (task && description.trim() != (task.description ?? '')) save({ description: description.trim() || null });
	}

	async function chooseDue(): Promise<void> {
		if (!task) return;
		const date = await pickDate(dueDate(task, timeZone) ?? undefined);
		if (!date) return;
		if (task.due && !task.dueAllDay) save({ due: at(date, dueTime(task)!), dueAllDay: false });
		else save({ due: allDayDue(date), dueAllDay: true });
	}

	async function chooseTime(): Promise<void> {
		if (!task) return;
		const time = await pickTime(dueTime(task) ?? undefined);
		if (time) save({ due: at(dueDate(task, timeZone) ?? Temporal.Now.plainDateISO(timeZone), time), dueAllDay: false });
	}

	const timeZone = Temporal.Now.timeZoneId();

	function dueTime(task: { due?: Date | null; dueAllDay: boolean }): Temporal.PlainTime | null {
		if (!task.due || task.dueAllDay) return null;
		return task.due.toTemporalInstant().toZonedDateTimeISO(timeZone).toPlainTime();
	}

	function at(date: Temporal.PlainDate, time: Temporal.PlainTime): Date {
		return new Date(date.toZonedDateTime({ timeZone, plainTime: time }).epochMilliseconds);
	}

	async function addSubtask(): Promise<void> {
		if (!task) return;
		const subtaskSummary = await promptText(text('tasks.add_subtask'), '', text('tasks.mobile.save'));
		if (subtaskSummary?.trim()) await addTask(task.listId, { summary: subtaskSummary.trim(), parentId: task.id });
	}

	async function remove(): Promise<void> {
		if (!task || !(await confirmAction(text('tasks.mobile.delete_task_confirm'), text('generic.delete')))) return;
		await deleteTask(task);
		toast(text('tasks.toast_task_deleted'));
		goBack();
	}
</script>

<page>
	<actionBar title={list?.name ?? ''}>
		<navigationButton android.systemIcon="ic_menu_back" />
		<actionItem text={text('generic.delete')} android.position="popup" ontap={() => attempt(remove)} />
	</actionBar>

	{#if task}
		<gridLayout rows="*, auto">
			<scrollView row="0">
				<stackLayout class="details">
					<textField
						class="summary plain"
						bind:text={summary}
						hint={text('tasks.mobile.title_hint')}
						returnKeyType="done"
						onblur={saveSummary}
						onreturnPress={saveSummary}
					/>

					<gridLayout rows="auto" columns="auto, *" class="field">
						<Icon col="0" icon={alignLeft} size={18} verticalAlignment="top" marginTop={14} />
						<textView
							col="1"
							class="plain"
							bind:text={description}
							hint={text('tasks.mobile.details_hint')}
							onblur={saveDescription}
						/>
					</gridLayout>

					<gridLayout rows="auto" columns="auto, *, auto" class="field" ontap={() => attempt(chooseDue)}>
						<Icon col="0" icon={calendar} size={18} class={task.due ? 'accent' : ''} verticalAlignment="middle" />
						<label
							col="1"
							class={task.due ? (isOverdue(task, timeZone) ? 'value overdue' : 'value') : 'value subtle'}
							text={dueDate(task, timeZone)?.toLocaleString(undefined, { dateStyle: 'full' }) ??
								text('tasks.mobile.add_date')}
						/>
						{#if task.due}
							<gridLayout col="2" class="clear" ontap={() => save({ due: null, dueAllDay: true })}>
								<Icon icon={xmark} size={16} />
							</gridLayout>
						{/if}
					</gridLayout>

					{#if task.due}
						<gridLayout rows="auto" columns="auto, *, auto" class="field" ontap={() => attempt(chooseTime)}>
							<Icon col="0" icon={clock} size={18} class={task.dueAllDay ? '' : 'accent'} verticalAlignment="middle" />
							<label
								col="1"
								class={task.dueAllDay ? 'value subtle' : 'value'}
								text={dueTime(task)?.toLocaleString(undefined, { timeStyle: 'short' }) ?? text('tasks.mobile.add_time')}
							/>
							{#if !task.dueAllDay}
								<gridLayout
									col="2"
									class="clear"
									ontap={() => save({ due: allDayDue(dueDate(task, timeZone)!), dueAllDay: true })}
								>
									<Icon icon={xmark} size={16} />
								</gridLayout>
							{/if}
						</gridLayout>
					{/if}

					{#each subtasks as subtask (subtask.id)}
						<stackLayout ontap={() => navigate({ page: TaskPage, props: { taskId: subtask.id } })}>
							<TaskItem
								task={subtask}
								ontoggle={() => attempt(() => updateTask(subtask, { completed: !subtask.completed }))}
							/>
						</stackLayout>
					{/each}

					<gridLayout rows="auto" columns="auto, *" class="field" ontap={() => attempt(addSubtask)}>
						<Icon col="0" icon={subtaskIcon} size={18} verticalAlignment="middle" />
						<label col="1" class="value subtle" text={text('tasks.add_subtask')} />
					</gridLayout>
				</stackLayout>
			</scrollView>

			<button
				row="1"
				class="complete"
				text={task.completed ? text('tasks.mobile.mark_pending') : text('tasks.mobile.mark_completed')}
				ontap={() => save({ completed: !task.completed })}
			/>
		</gridLayout>
	{/if}
</page>

<style>
	.details {
		padding: 8 8 24 8;
	}

	.summary {
		font-size: 24;
		margin: 0 8 8 8;
	}

	.field {
		padding: 4 12;
	}

	.field textView {
		margin-left: 12;
	}

	.value {
		margin-left: 20;
		padding: 12 0;
	}

	.overdue {
		color: var(--fg-error);
	}

	.clear {
		padding: 12;
	}

	.complete {
		margin: 12 16;
	}
</style>
