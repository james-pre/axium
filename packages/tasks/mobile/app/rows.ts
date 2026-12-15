import { buildTaskTree, type Task, type TaskTreeNode } from '@axium/tasks/common';

export interface TaskRow {
	type: 'task';
	task: Task;
	depth: number;
}

export interface CompletedRow {
	type: 'completed';
	count: number;
	expanded: boolean;
}

export type Row = TaskRow | CompletedRow;

export type CompletedSubtasks = 'inline' | 'mirror';

function flatten(nodes: TaskTreeNode[], depth: number, include: (node: TaskTreeNode) => boolean, rows: Row[]): void {
	for (const node of nodes) {
		if (!include(node)) continue;
		rows.push({ type: 'task', task: node.task, depth });
		flatten(node.subtasks, depth + 1, include, rows);
	}
}

/**
 * Lays out a list's tasks as rows, with subtasks under their parents and finished tasks in a completed section.
 * With `mirror`, completed subtasks of pending tasks move to that section too.
 */
export function taskRows(tasks: Task[], completedSubtasks: CompletedSubtasks, expanded: boolean): Row[] {
	const tree = buildTaskTree(tasks);
	const rows: Row[] = [];

	const pending = tree.filter(node => node.all != 'completed');
	flatten(pending, 0, node => completedSubtasks == 'inline' || node.all != 'completed', rows);

	const completed = completedSubtasks == 'inline' ? tree.filter(node => node.all == 'completed') : null;
	const count = completed?.length ?? tasks.filter(task => task.completed).length;
	if (!count) return rows;

	rows.push({ type: 'completed', count, expanded });
	if (!expanded) return rows;

	if (completed) flatten(completed, 0, () => true, rows);
	else for (const task of tasks) if (task.completed) rows.push({ type: 'task', task, depth: 0 });

	return rows;
}

/** A list as indented checkbox lines, for sharing as text */
export function exportTasks(tasks: Task[]): string {
	const lines: string[] = [];
	function add(nodes: TaskTreeNode[], depth: number): void {
		for (const node of nodes) {
			lines.push(`${'\t'.repeat(depth)}[${node.task.completed ? 'x' : ' '}] ${node.task.summary ?? ''}`);
			add(node.subtasks, depth + 1);
		}
	}
	add(buildTaskTree(tasks), 0);
	return lines.join('\n');
}
