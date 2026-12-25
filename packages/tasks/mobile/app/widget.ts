import type { AccountInfo } from '@axium/mobile/account';
import { newAction } from '@axium/mobile/intents';
import { launchIntent } from '@axium/mobile/notifications';
import { defineWidget, listViews, type WidgetRow } from '@axium/mobile/widgets';
import { taskLists, updateTask, type ListWithTasks } from '@axium/tasks/client/sync';
import { buildTaskTree, formatDue, isOverdue, type Task, type TaskTreeNode } from '@axium/tasks/common';
import { text } from '@james-pre/locales';
import { taskSync } from './sync';

/** The choice to show tasks with a due date from every list */
const dueChoice = 'due';

function taskRow(task: Task, depth: number, listName?: string): WidgetRow {
	const timeZone = Temporal.Now.timeZoneId();
	return {
		key: task.id,
		title: task.summary || text('tasks.mobile.untitled'),
		detail: [formatDue(task, timeZone), listName].filter(Boolean).join('   '),
		isUrgent: isOverdue(task, timeZone),
		depth,
		check: { isChecked: !!task.completed, action: task.completed ? 'reopen' : 'complete', value: `${task.listId}/${task.id}` },
		url: `/tasks/${task.listId}?task=${task.id}`,
	};
}

function dueRows(lists: ListWithTasks[]): WidgetRow[] {
	return lists
		.flatMap(list => list.tasks.filter(task => task.due && !task.completed).map(task => ({ task, list })))
		.sort((first, second) => +first.task.due! - +second.task.due!)
		.map(({ task, list }) => taskRow(task, 0, list.name));
}

/** Tasks that aren't completed, along with the ones they are part of */
function pendingRows(nodes: TaskTreeNode[], depth: number = 0): WidgetRow[] {
	return nodes.flatMap(({ all, task, subtasks }) =>
		all == 'completed' ? [] : [taskRow(task, depth), ...pendingRows(subtasks, depth + 1)]
	);
}

async function setCompleted(account: AccountInfo, value: string, completed: boolean): Promise<void> {
	const [listId, id] = value.split('/');
	await updateTask(taskSync(account), { id, listId }, { completed });
}

defineWidget({
	provider: 'app.axium.WidgetProvider',
	sync: taskSync,
	render(widget) {
		const lists = taskLists(taskSync(widget.account));
		const isDue = widget.choice == dueChoice;
		const list = lists.find(list => list.id == widget.choice) ?? lists[0];
		const url = isDue || !list ? '/tasks' : '/tasks/' + list.id;

		return listViews(widget, {
			title: isDue ? text('tasks.mobile.widget.due') : (list?.name ?? text('app_name.tasks')),
			url,
			add: list && { label: text('tasks.new_task'), intent: launchIntent(url).setAction(newAction) },
			rows: isDue ? dueRows(lists) : pendingRows(buildTaskTree(list?.tasks ?? [])),
			empty: list ? text('tasks.pending_empty') : text('tasks.no_lists'),
		});
	},
	choices(account) {
		const lists = taskLists(taskSync(account));
		return {
			title: text('tasks.mobile.widget.choose'),
			choices: [{ id: dueChoice, name: text('tasks.mobile.widget.due') }, ...lists],
			initial: lists[0]?.id ?? dueChoice,
		};
	},
	actions: {
		complete: (account, value) => setCompleted(account, value, true),
		reopen: (account, value) => setCompleted(account, value, false),
	},
});
