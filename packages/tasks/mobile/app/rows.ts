import { buildTaskTree, type Task, type TaskTreeNode, type TaskTreeStatus } from '@axium/tasks/common';

type Status = Exclude<TaskTreeStatus, null>;

export interface TaskRow {
	type: 'task';
	task: Task;
	depth: number;
	/** Whether the task is only shown for context, in the section its subtasks are in but it isn't */
	mirror: boolean;
}

export interface CompletedRow {
	type: 'completed';
	count: number;
	expanded: boolean;
}

export type Row = TaskRow | CompletedRow;

export type CompletedSubtasks = 'inline' | 'mirror';

/** A key for each row, since a task can be in both sections */
export function rowKey(row: Row): string {
	if (row.type == 'completed') return 'completed';
	return row.mirror ? 'mirror:' + row.task.id : row.task.id;
}

function flatten(
	nodes: TaskTreeNode[],
	depth: number,
	include: (node: TaskTreeNode) => boolean,
	mirrors: Status | null,
	rows: Row[]
): void {
	for (const node of nodes) {
		if (!include(node)) continue;
		const status: Status = node.task.completed ? 'completed' : 'pending';
		rows.push({ type: 'task', task: node.task, depth, mirror: status == mirrors });
		flatten(node.subtasks, depth + 1, include, mirrors, rows);
	}
}

/**
 * Lays out a list's tasks as rows, with subtasks under their parents and finished tasks in a completed section.
 * With `mirror`, each section has the subtasks in its state, under mirrors of parents in the other state, like on the web.
 */
export function taskRows(tasks: Task[], completedSubtasks: CompletedSubtasks, expanded: boolean): Row[] {
	const tree = buildTaskTree(tasks);
	const rows: Row[] = [];
	const inline = completedSubtasks == 'inline';

	if (inline)
		flatten(
			tree.filter(node => node.all != 'completed'),
			0,
			() => true,
			null,
			rows
		);
	else flatten(tree, 0, node => node.all != 'completed', 'completed', rows);

	const completed = tree.filter(node => node.all == 'completed');
	const count = inline ? completed.length : tasks.filter(task => task.completed).length;
	if (!count) return rows;

	rows.push({ type: 'completed', count, expanded });
	if (!expanded) return rows;

	if (inline) flatten(completed, 0, () => true, null, rows);
	else flatten(tree, 0, node => node.all != 'pending', 'pending', rows);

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
