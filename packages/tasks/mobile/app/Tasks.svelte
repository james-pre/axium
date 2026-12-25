<script lang="ts">
	import * as preferences from '@axium/client/preferences';
	import { prefix } from '@axium/client/requests';
	import type { AccountInfo } from '@axium/mobile/account';
	import { syncWhileOpen } from '@axium/mobile/sync';
	import AppHeader from '@axium/mobile/components/AppHeader';
	import FloatingButton from '@axium/mobile/components/FloatingButton';
	import Icon from '@axium/mobile/components/Icon';
	import LoadStatus from '@axium/mobile/components/LoadStatus';
	import { showForm } from '@axium/mobile/forms';
	import chevronDown from '@axium/mobile/icons/chevron-down';
	import chevronRight from '@axium/mobile/icons/chevron-right';
	import ellipsis from '@axium/mobile/icons/ellipsis-vertical';
	import plus from '@axium/mobile/icons/plus';
	import subtaskIcon from '@axium/mobile/icons/arrow-turn-down-right';
	import gear from '@axium/mobile/icons/gear';
	import hashtag from '@axium/mobile/icons/hashtag';
	import link from '@axium/mobile/icons/link-horizontal';
	import pen from '@axium/mobile/icons/pen';
	import circle from '@axium/mobile/icons/regular/circle';
	import deleteCompletedIcon from '@axium/mobile/icons/regular/trash-can-check';
	import share from '@axium/mobile/icons/share-nodes';
	import trash from '@axium/mobile/icons/trash';
	import { Loader } from '@axium/mobile/loader.svelte';
	import { attempt, confirmAction, copyText, onBack, shareText, showMenu, toast } from '@axium/mobile/ui';
	import {
		addTask,
		createList,
		deleteList,
		deleteTask,
		listAction,
		updateList,
		updateTask,
		type ListWithTasks,
		type TaskChanges,
	} from '@axium/tasks/client/sync';
	import { TaskListInit, TasksPreferences, type Task } from '@axium/tasks/common';
	import { text } from '@james-pre/locales';
	import { onDestroy, tick, untrack } from 'svelte';
	import { savedPreferences, updateReminders } from './reminders';
	import { requested } from './requests.svelte';
	import { exportTasks, rowKey, taskRows, type CompletedSubtasks } from './rows';
	import { openLists, store } from './store.svelte';
	import TaskItem from './TaskItem.svelte';
	import { taskSync } from './sync';

	const { account }: { account: AccountInfo } = $props();

	const sync = taskSync(account);

	let expanded = $state(false),
		tasksPreferences = $state.raw<TasksPreferences | null>(savedPreferences(account.userId)),
		editing = $state<{ id: string; isNew: boolean; mirror: boolean } | null>(null);

	const debug = $derived(!!account.preferences.debug);
	const homeTimeZone = $derived(account.preferences.time_zone ?? 'UTC');
	const completedSubtasks = $derived<CompletedSubtasks>(tasksPreferences?.show_completed_subtasks ?? 'inline');

	const list = $derived(store.lists.find(list => list.id == store.selected));
	const rows = $derived(list ? taskRows(list.tasks, completedSubtasks, expanded) : []);

	const listInfo = { prefix: 'tasks.mobile.list_init' };

	/** Brings the lists and settings up to date, keeping the saved lists when that fails, such as offline. */
	const loader = new Loader(async () => {
		[, tasksPreferences] = await Promise.all([sync.pull(), preferences.get(account.userId, 'tasks')]);
	});

	$effect(() => {
		if (!tasksPreferences) return;
		updateReminders(store.lists, { userId: account.userId, timeZone: homeTimeZone, preferences: tasksPreferences });
	});

	onDestroy(openLists(account));
	void loader.run();
	onDestroy(syncWhileOpen(sync));

	function edit(id: string, isNew: boolean = false, mirror: boolean = false): void {
		editing = { id, isNew, mirror };
	}

	onDestroy(
		onBack(() => {
			if (!editing) return false;
			editing = null;
			return true;
		})
	);

	async function newTask(): Promise<void> {
		if (!list) return;
		edit(await addTask(sync, list.id, { summary: '' }), true);
	}

	/** Makes a task from what another app shared, in the list the user picks. */
	async function addShared(shared: TaskChanges): Promise<void> {
		async function addTo(listId: string): Promise<void> {
			store.selected = listId;
			edit(await addTask(sync, listId, shared), false);
		}

		if (!store.lists.length) throw new Error(text('tasks.no_lists'));
		if (store.lists.length == 1) return await addTo(store.lists[0].id);
		await tick();
		await showMenu(
			{ header: text('tasks.mobile.choose_list') },
			...store.lists.map(({ id, name }) => ({ text: name, action: () => addTo(id) }))
		);
	}

	/** Opens what a link, widget, shortcut or another app asked for, once there are lists. */
	$effect(() => {
		if (!store.ready) return;
		const { listId, taskId, isNew, shared } = $state.snapshot(requested);
		if (!listId && !isNew && !shared) return;
		Object.assign(requested, { listId: null, taskId: null, isNew: false, shared: null });

		untrack(() => {
			if (listId && !store.lists.some(list => list.id == listId)) return void loader.run().then(() => (store.selected = listId));
			if (listId) store.selected = listId;
			if (taskId) edit(taskId);
			if (isNew) void attempt(newTask);
			if (shared) void attempt(() => addShared(shared));
		});
	});

	async function newList(): Promise<void> {
		const init = await showForm({
			title: text('tasks.new_list'),
			schema: TaskListInit,
			submitText: text('tasks.list_init.submit'),
			localeInfo: listInfo,
		});
		if (init) store.selected = await createList(sync, account.userId, init);
	}

	async function editPreferences(): Promise<void> {
		const current = await preferences.get(account.userId, 'tasks');
		const updated = await showForm({
			title: text('AppPreferences.title', { name: text('app_name.tasks') }),
			schema: TasksPreferences,
			initial: current,
			submitText: text('AppPreferences.save'),
		});
		if (!updated) return;
		tasksPreferences = await preferences.set(account.userId, 'tasks', updated);
		toast(text('AppPreferences.toast_saved'));
	}

	async function renameList(current: ListWithTasks): Promise<void> {
		const changes = await showForm({
			title: text('tasks.mobile.rename_list'),
			schema: TaskListInit,
			initial: { name: current.name, description: current.description },
			submitText: text('generic.change'),
			localeInfo: listInfo,
		});
		if (changes) await updateList(sync, current.id, changes);
	}

	async function removeList(current: ListWithTasks): Promise<void> {
		const message = `${text('tasks.mobile.delete_list_confirm', { name: current.name })}\n${text('generic.action_irreversible')}`;
		if (!(await confirmAction(message, text('generic.delete')))) return;
		await deleteList(sync, current.id);
		toast(text('tasks.toast_list_deleted'));
	}

	function menu(): Promise<void> {
		const current = list;
		const hasCompleted = !!current?.tasks.some(task => task.completed);
		return showMenu(
			{ header: current?.name ?? text('app_name.tasks') },
			current && { icon: pen, text: text('tasks.mobile.rename_list'), action: () => renameList(current) },
			current && { icon: share, text: text('generic.share'), action: () => shareText(exportTasks(current.tasks), current.name) },
			current && { icon: link, text: text('tasks.copy_link'), action: () => copyText(new URL(`/tasks/${current.id}`, prefix).href) },
			current &&
				hasCompleted && {
					icon: circle,
					text: text('tasks.mark_all_pending'),
					action: async () => {
						await listAction(sync, current, 'mark_all_pending');
						toast(text('tasks.toast_all_pending'));
					},
				},
			current &&
				hasCompleted && {
					icon: deleteCompletedIcon,
					text: text('tasks.delete_completed'),
					action: async () => {
						await listAction(sync, current, 'delete_completed');
						toast(text('tasks.toast_delete_completed'));
					},
				},
			debug && current && { icon: hashtag, text: text('tasks.copy_id'), action: () => copyText(current.id) },
			{ icon: gear, text: text('generic.preferences'), action: editPreferences },
			current && { icon: trash, text: text('tasks.mobile.delete_list'), danger: true, action: () => removeList(current) }
		);
	}

	/** The actions the web app offers in a task's context menu */
	function taskMenu(task: Task): Promise<void> {
		return showMenu(
			{ header: task.summary || text('tasks.mobile.untitled') },
			{
				icon: subtaskIcon,
				text: text('tasks.add_subtask'),
				action: async () => edit(await addTask(sync, task.listId, { summary: '', parentId: task.id }), true),
			},
			debug && { icon: hashtag, text: text('tasks.copy_id'), action: () => copyText(task.id) },
			{
				icon: trash,
				text: text('generic.delete'),
				danger: true,
				action: async () => {
					if (editing?.id == task.id) editing = null;
					await deleteTask(sync, task);
					toast(text('tasks.toast_task_deleted'));
				},
			}
		);
	}
</script>

<gridLayout rows="auto, auto, *" class="Tasks">
	<AppHeader row="0" title={text('app_name.tasks')} {account} {sync} refresh={loader.run}>
		<gridLayout class="header-action" verticalAlignment="middle" ontap={() => attempt(menu)}>
			<Icon icon={ellipsis} size={20} />
		</gridLayout>
	</AppHeader>

	<scrollView row="1" orientation="horizontal" scrollBarIndicatorVisible={false}>
		<stackLayout orientation="horizontal" class="tab-bar">
			{#each store.lists as tab (tab.id)}
				<label text={tab.name} class={tab.id == store.selected ? 'tab selected' : 'tab'} ontap={() => (store.selected = tab.id)} />
			{/each}
			<gridLayout rows="auto" columns="auto, auto" class="tab" ontap={() => attempt(newList)}>
				<Icon col="0" icon={plus} size={14} verticalAlignment="middle" />
				<label col="1" text={text('tasks.new_list')} marginLeft={6} />
			</gridLayout>
		</stackLayout>
	</scrollView>

	<gridLayout row="2">
		<pullToRefresh refreshing={loader.loading} onrefresh={loader.run}>
			<scrollView>
				<stackLayout class="rows">
					{#each rows as row (rowKey(row))}
						{#if row.type == 'task'}
							{const active = $derived(editing?.id == row.task.id && editing.mirror == row.mirror)}
							<TaskItem
								task={row.task}
								depth={row.depth}
								mirror={row.mirror}
								{active}
								isNew={active && editing!.isNew}
								ontoggle={() => attempt(() => updateTask(sync, row.task, { completed: !row.task.completed }))}
								onselect={() => edit(row.task.id, false, row.mirror)}
								ondone={() => (editing = null)}
								onlongPress={() => attempt(() => taskMenu(row.task))}
							/>
						{:else}
							<gridLayout rows="auto" columns="*, auto" class="completed-heading" ontap={() => (expanded = !expanded)}>
								<label col="0" text={text('tasks.completed_heading', { count: row.count })} />
								<Icon col="1" icon={row.expanded ? chevronDown : chevronRight} size={14} verticalAlignment="middle" />
							</gridLayout>
						{/if}
					{/each}
				</stackLayout>
			</scrollView>
		</pullToRefresh>

		{#if !store.ready}
			<LoadStatus error={loader.error} onretry={loader.run} />
		{:else if !store.lists.length}
			<label class="subtle list-message" text={text('tasks.no_lists')} textWrap verticalAlignment="top" />
		{:else if !rows.length}
			<label class="subtle list-message" text={text('tasks.pending_empty')} textWrap verticalAlignment="top" />
		{/if}

		{#if list}
			<FloatingButton icon={plus} ontap={newTask} />
		{/if}
	</gridLayout>
</gridLayout>

<style>
	.header-action {
		padding: 8 12;
	}

	.rows {
		padding-bottom: 96;
	}

	.completed-heading {
		padding: 16 20;
		font-weight: bold;
	}
</style>
