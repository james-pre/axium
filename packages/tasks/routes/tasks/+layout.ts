import { connect } from '@axium/client/socket';
import { schemas } from '@axium/client/sync';
import { layoutSession } from '@axium/client/user';
import { TaskList } from '@axium/tasks/common';

schemas.set('task_lists', TaskList);

export const ssr = false;

export async function load({ parent }) {
	const session = await layoutSession(parent);

	if (session) await connect().catch(() => null);

	return { session };
}
