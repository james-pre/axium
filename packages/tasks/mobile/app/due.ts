import { pickDateAndTime } from '@axium/mobile/ui';
import { allDayDue, dueDate, type Task } from '@axium/tasks/common';
import { text } from '@james-pre/locales';
import { updateTask } from './store.svelte';

/** The time of day a task is due in `timeZone`, or `null` for tasks due on a day */
export function dueTime(task: Pick<Task, 'due' | 'dueAllDay'>, timeZone: string): Temporal.PlainTime | null {
	if (!task.due || task.dueAllDay) return null;
	return task.due.toTemporalInstant().toZonedDateTimeISO(timeZone).toPlainTime();
}

/** Lets the user pick when a task is due, then saves it; "All day" leaves out the time. */
export async function chooseDue(task: Task): Promise<void> {
	const timeZone = Temporal.Now.timeZoneId();
	const picked = await pickDateAndTime({ date: dueDate(task, timeZone), time: dueTime(task, timeZone) }, text('tasks.due.all_day'));
	if (!picked) return;
	if (!picked.time) return await updateTask(task, { due: allDayDue(picked.date), dueAllDay: true });
	const due = picked.date.toZonedDateTime({ timeZone, plainTime: picked.time });
	await updateTask(task, { due: new Date(due.epochMilliseconds), dueAllDay: false });
}

export function clearDue(task: Task): Promise<void> {
	return updateTask(task, { due: null, dueAllDay: true });
}
