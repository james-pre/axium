import { finishIntent, newAction, onIntent } from '@axium/mobile/intents';
import { takeShared } from '@axium/mobile/sharing';
import type { TaskChanges } from '@axium/tasks/client/sync';
import { TaskInit } from '@axium/tasks/common';

/** What was asked for from outside the app, such as with a link, widget or shortcut */
export const requested = $state<{
	listId: string | null;
	taskId: string | null;
	/** Whether to start a new task in the list */
	isNew: boolean;
	/** What a task made from shared text starts with */
	shared: TaskChanges | null;
}>({ listId: null, taskId: null, isNew: false, shared: null });

/** Splits shared text into a task's title and details, shortening both to what a task can have. */
function taskFrom(subject: string, content: string): TaskChanges {
	const [first, ...others] = subject ? [subject, content] : content.trim().split('\n');
	const summaryLimit = TaskInit.shape.summary.unwrap().maxLength!;
	const isLong = first.length > summaryLimit;
	const summary = isLong ? first.slice(0, summaryLimit - 1) + '…' : first;
	const description = (isLong ? [first, ...others] : others).join('\n').trim();
	return { summary, description: description.slice(0, TaskInit.shape.description.unwrap().unwrap().maxLength!) || null };
}

onIntent(intent => {
	const shared = takeShared(intent);
	if (shared) {
		requested.shared = taskFrom(shared.subject.trim(), shared.text);
		return;
	}

	const data = intent.getData();
	const [, plugin, listId] = data?.getPath()?.split('/') ?? [];
	const isNew = intent.getAction() == newAction;
	if (plugin != 'tasks' && !isNew) return;

	requested.listId = listId || null;
	requested.taskId = data?.getQueryParameter('task') ?? null;
	requested.isNew = isNew;
	finishIntent(intent);
});
