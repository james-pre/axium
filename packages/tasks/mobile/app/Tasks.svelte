<script lang="ts">
	import * as preferences from '@axium/client/preferences';
	import { fetchAPI, prefix } from '@axium/client/requests';
	import type { AccountInfo } from '@axium/mobile/account';
	import { onIntent } from '@axium/mobile/intents';
	import { syncWhileOpen } from '@axium/mobile/sync';
	import Icon from '@axium/mobile/components/Icon';
	import SyncIndicator from '@axium/mobile/components/SyncIndicator';
	import UserPicture from '@axium/mobile/components/UserPicture';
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
	import { attempt, confirmAction, errorMessage, promptText, shareText, showMenu, toast } from '@axium/mobile/ui';
	import { TaskListInit, TasksPreferences, type Task } from '@axium/tasks/common';
	import { text } from '@james-pre/locales';
	import { navigate, showModal } from '@nativescript-community/svelte-native';
	import { Template } from '@nativescript-community/svelte-native/components';
	import { Utils, type EventData, type ListView } from '@nativescript/core';
	import { onDestroy } from 'svelte';
	import NewTask from './NewTask.svelte';
	import { askForNotifications, savedReminderContext, scheduleReminders } from './reminders';
	import { exportTasks, taskRows, type CompletedRow, type CompletedSubtasks, type Row, type TaskRow } from './rows';
	import {
		addTask,
		createList,
		deleteList,
		deleteTask,
		listAction,
		openLists,
		store,
		updateList,
		updateTask,
		type ListWithTasks,
	} from './store.svelte';
	import TaskItem from './TaskItem.svelte';
	import TaskPage from './TaskPage.svelte';
	import { taskSync } from './sync';

	const { account }: { account: AccountInfo } = $props();

	const saved = savedReminderContext(account.userId);
	const sync = taskSync(account);

	let loading = $state(false),
		error = $state<string | null>(null),
		expanded = $state(false),
		tasksPreferences = $state.raw<TasksPreferences | null>(saved?.preferences ?? null),
		homeTimeZone = $state(saved?.timeZone ?? 'UTC'),
		debug = $state(false);

	const completedSubtasks = $derived<CompletedSubtasks>(tasksPreferences?.show_completed_subtasks ?? 'inline');

	const list = $derived(store.lists.find(list => list.id == store.selected));
	const rows = $derived(list ? taskRows(list.tasks, completedSubtasks, expanded) : []);

	const listInfo = { prefix: 'tasks.mobile.list_init' };

	async function loadSettings(): Promise<void> {
		const { user } = await fetchAPI('GET', 'session');
		debug = !!user.preferences?.debug;
		homeTimeZone = user.preferences?.time_zone ?? 'UTC';
		tasksPreferences = await preferences.get(account.userId, 'tasks');
	}

	/** Brings the lists and settings up to date, keeping the saved lists when that fails, such as offline. */
	async function load(): Promise<void> {
		loading = true;
		error = null;
		try {
			await Promise.all([sync.pull(), loadSettings()]);
		} catch (thrown) {
			error = errorMessage(thrown);
		} finally {
			loading = false;
		}
	}

	/** Selects the list a link opens, such as a reminder for `/tasks/<list ID>`, returning whether there was one. */
	function selectLinkedList(intent: android.content.Intent | null | undefined): boolean {
		const [, plugin, listId] = intent?.getData()?.getPath()?.split('/') ?? [];
		if (plugin != 'tasks' || !listId) return false;
		store.selected = listId;
		return true;
	}

	$effect(() => {
		if (!tasksPreferences) return;
		const count = scheduleReminders(store.lists, { userId: account.userId, timeZone: homeTimeZone, preferences: tasksPreferences });
		const activity = Utils.android.getCurrentActivity();
		if (count && activity) void askForNotifications(activity);
	});

	onDestroy(openLists(account));
	selectLinkedList(Utils.android.getCurrentActivity()?.getIntent());
	void load();
	onDestroy(syncWhileOpen(sync));

	onDestroy(
		onIntent(intent => {
			if (selectLinkedList(intent)) void load();
		})
	);

	/** Redraws the rows after returning from a task, since a list view misses changes made while its page is hidden. */
	function watchNavigation(event: EventData): void {
		const listView = event.object as ListView;
		listView.page?.on('navigatedTo', () => listView.refresh());
	}

	function toggle(task: Task): void {
		void attempt(() => updateTask(task, { completed: !task.completed }));
	}

	function open(task: Task): void {
		void navigate({ page: TaskPage, props: { taskId: task.id } });
	}

	function onRowTap(row: Row): void {
		if (row.type == 'completed') expanded = !expanded;
		else open(row.task);
	}

	async function newTask(): Promise<void> {
		if (!list) return;
		const init = await showModal<
			{ summary: string; description: string | null; due: Date | null; dueAllDay: boolean } | undefined,
			Record<string, never>
		>({
			page: NewTask,
			props: {},
			fullscreen: false,
		});
		if (init) await addTask(list.id, init);
	}

	async function newList(): Promise<void> {
		const init = await showForm({
			title: text('tasks.new_list'),
			schema: TaskListInit,
			submitText: text('tasks.list_init.submit'),
			localeInfo: listInfo,
		});
		if (init) await createList(account.userId, init);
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
		if (changes) await updateList(current, changes);
	}

	async function removeList(current: ListWithTasks): Promise<void> {
		const message = `${text('tasks.mobile.delete_list_confirm', { name: current.name })}\n${text('generic.action_irreversible')}`;
		if (!(await confirmAction(message, text('generic.delete')))) return;
		await deleteList(current);
		toast(text('tasks.toast_list_deleted'));
	}

	function copyText(value: string): void {
		Utils.copyToClipboard(value);
		toast(text('mobile.copied'));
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
						await listAction(current, 'mark_all_pending');
						toast(text('tasks.toast_all_pending'));
					},
				},
			current &&
				hasCompleted && {
					icon: deleteCompletedIcon,
					text: text('tasks.delete_completed'),
					action: async () => {
						await listAction(current, 'delete_completed');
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
				action: async () => {
					const summary = await promptText(text('tasks.add_subtask'), '', text('tasks.mobile.save'));
					if (summary?.trim()) await addTask(task.listId, { summary: summary.trim(), parentId: task.id });
				},
			},
			debug && { icon: hashtag, text: text('tasks.copy_id'), action: () => copyText(task.id) },
			{
				icon: trash,
				text: text('generic.delete'),
				danger: true,
				action: async () => {
					await deleteTask(task);
					toast(text('tasks.toast_task_deleted'));
				},
			}
		);
	}
</script>

<gridLayout rows="auto, auto, *" class="Tasks">
	<gridLayout rows="auto" row="0" columns="*, auto, auto, auto" class="header">
		<label col="0" class="app-title" text={text('app_name.tasks')} verticalAlignment="middle" />
		<SyncIndicator col="1" store={sync} refresh={load} />
		<gridLayout col="2" class="header-action" ontap={() => attempt(menu)}>
			<Icon icon={ellipsis} size={20} />
		</gridLayout>
		<UserPicture col="3" user={{ id: account.userId, name: account.name }} size={34} verticalAlignment="middle" />
	</gridLayout>

	<scrollView row="1" orientation="horizontal" scrollBarIndicatorVisible={false}>
		<stackLayout orientation="horizontal" class="tabs">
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
		<pullToRefresh refreshing={loading} onrefresh={load}>
			<listView
				items={rows}
				itemTemplateSelector={(row: Row) => row.type}
				onitemTap={event => onRowTap(rows[event.index])}
				separatorColor="transparent"
				onloaded={watchNavigation}
			>
				<Template key="task">
					{#snippet children({ item })}
						{const row = $derived(item as TaskRow)}
						<TaskItem
							task={row.task}
							depth={row.depth}
							ontoggle={() => toggle(row.task)}
							onlongPress={() => attempt(() => taskMenu(row.task))}
						/>
					{/snippet}
				</Template>
				<Template key="completed">
					{#snippet children({ item })}
						{const row = $derived(item as CompletedRow)}
						<gridLayout rows="auto" columns="*, auto" class="completed-heading">
							<label col="0" text={text('tasks.completed_heading', { count: row.count })} />
							<Icon col="1" icon={row.expanded ? chevronDown : chevronRight} size={14} verticalAlignment="middle" />
						</gridLayout>
					{/snippet}
				</Template>
			</listView>
		</pullToRefresh>

		{#if !store.ready && !error}
			<activityIndicator busy={true} verticalAlignment="top" marginTop={32} />
		{:else if !store.ready}
			<label class="error message" text={error ?? ''} textWrap={true} verticalAlignment="top" />
		{:else if !store.lists.length}
			<label class="subtle message" text={text('tasks.mobile.no_lists')} textWrap={true} verticalAlignment="top" />
		{:else if !rows.length}
			<label class="subtle message" text={text('tasks.pending_empty')} textWrap={true} verticalAlignment="top" />
		{/if}

		{#if list}
			<gridLayout class="fab" horizontalAlignment="right" verticalAlignment="bottom" ontap={() => attempt(newTask)}>
				<Icon icon={plus} size={24} class="accent" horizontalAlignment="center" verticalAlignment="middle" />
			</gridLayout>
		{/if}
	</gridLayout>
</gridLayout>

<style>
	.header {
		padding: 12 16 4 20;
	}

	.app-title {
		font-size: 24;
		color: var(--fg-strong);
	}

	.header-action {
		padding: 8 12;
	}

	.tabs {
		padding: 0 12;
		border-bottom-width: 1;
		border-bottom-color: var(--bg-alt);
	}

	.tab {
		padding: 12 10;
		margin: 0 4;
		font-size: 15;
		opacity: 0.69;
		border-bottom-width: 3;
		border-bottom-color: transparent;
	}

	.tab.selected {
		opacity: 1;
		color: var(--fg-accent);
		border-bottom-color: var(--fg-accent);
	}

	.completed-heading {
		padding: 16 20;
		font-weight: bold;
	}

	.message {
		padding: 32 24;
		text-align: center;
	}

	.fab {
		width: 60;
		height: 60;
		border-radius: 18;
		margin: 24;
		background-color: var(--bg-alt);
		border-width: 1;
		border-color: var(--border-accent-color);
	}
</style>
