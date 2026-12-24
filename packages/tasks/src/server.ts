import type { UserInternal } from '@axium/core';
import { $API, type AsyncResult } from '@axium/core/api';
import * as acl from '@axium/server/acl';
import { authRequestForItem, checkAuthForUser } from '@axium/server/auth';
import { database, type Schema } from '@axium/server/database';
import type { FromFile as FromSchemaFile } from '@axium/server/db/schema';
import { parseBody, withError } from '@axium/server/requests';
import { addRoute } from '@axium/server/routes';
import { addObjectType as addSyncObjectType } from '@axium/server/sync';
import type { ExpressionBuilder } from 'kysely';
import { jsonArrayFrom } from 'kysely/helpers/postgres';
import * as z from 'zod';
import type schema from '../db.json';
import { TaskInit, TaskListInit, TaskListUpdate, type Task } from './common.js';
import * as reminders from './reminders.js';

declare module '@axium/server/database' {
	export interface Schema extends FromSchemaFile<typeof schema> {}
}

function listExtraFields(user: Pick<UserInternal, 'id' | 'roles' | 'tags'>) {
	return (eb: ExpressionBuilder<Schema, 'task_lists'>) => [
		jsonArrayFrom(eb.selectFrom('tasks').selectAll().whereRef('tasks.listId', '=', 'task_lists.id'))
			.$castTo<Task[]>()
			.as('tasks'),
		acl.existsIn('task_lists', user)(eb).$castTo<boolean>().as('isShared'),
	];
}

addSyncObjectType('task_lists', {
	queryAdditions: (qb, user) => qb.select(listExtraFields(user)),
});

addRoute({
	path: '/api/users/:id/task_lists',
	params: { id: z.uuid() },
	async GET(request, { id: userId }): AsyncResult<'GET', 'users/:id/task_lists'> {
		const { user } = await checkAuthForUser(request, userId);

		const lists = await database
			.selectFrom('task_lists')
			.selectAll()
			.select(listExtraFields(user))
			.select(acl.from('task_lists'))
			.where(acl.userHasAccess('task_lists', user))
			.execute()
			.catch(withError('Could not get task lists'));

		return lists;
	},
	async PUT(request, { id: userId }): AsyncResult<'PUT', 'users/:id/task_lists'> {
		const init = await parseBody(request, $API['users/:id/task_lists'].PUT[0]);

		const { user } = await checkAuthForUser(request, userId);

		const existing =
			init.id &&
			(await database
				.selectFrom('task_lists')
				.selectAll()
				.select(listExtraFields(user))
				.select(acl.from('task_lists'))
				.where('id', '=', init.id)
				.where('userId', '=', userId)
				.executeTakeFirst());
		if (existing) return existing;

		return Object.assign(
			await database
				.insertInto('task_lists')
				.values({ ...init, userId })
				.returningAll()
				.executeTakeFirstOrThrow()
				.catch(withError('Could not create task list')),
			{ isShared: false, acl: [] }
		);
	},
});

addRoute({
	path: '/api/task_lists/:id',
	params: { id: z.uuid() },
	async GET(request, { id }): AsyncResult<'GET', 'task_lists/:id'> {
		const { item, fromACL } = await authRequestForItem(request, 'task_lists', id, { read: true });

		const tasks = await database
			.selectFrom('tasks')
			.selectAll()
			.where('listId', '=', id)
			.execute()
			.catch(withError('Could not get tasks'));

		return Object.assign(item, { tasks, isShared: fromACL });
	},
	async PUT(request, { id: listId }): AsyncResult<'PUT', 'task_lists/:id'> {
		const init = await parseBody(request, $API['task_lists/:id'].PUT[0]);

		const { fromACL } = await authRequestForItem(request, 'task_lists', listId, { edit: true });

		const existing =
			init.id &&
			(await database.selectFrom('tasks').selectAll().where('id', '=', init.id).where('listId', '=', listId).executeTakeFirst());
		if (existing) return existing;

		const task = await database
			.insertInto('tasks')
			.values({ summary: '', ...init, listId })
			.returningAll()
			.executeTakeFirstOrThrow()
			.catch(withError('Could not update task list'));

		await reminders.update(task);

		return Object.assign(task, { isShared: fromACL });
	},
	async PATCH(request, { id }): AsyncResult<'PATCH', 'task_lists/:id'> {
		const init = await parseBody(request, TaskListInit);

		const { item, fromACL } = await authRequestForItem(request, 'task_lists', id, { edit: true });

		return Object.assign(
			await database
				.updateTable('task_lists')
				.set(init)
				.where('id', '=', id)
				.returningAll()
				.executeTakeFirstOrThrow()
				.catch(withError('Could not update task list')),
			{ isShared: fromACL, acl: item.acl }
		);
	},
	async POST(request, { id }): AsyncResult<'POST', 'task_lists/:id'> {
		const body = await parseBody(request, TaskListUpdate);

		await authRequestForItem(request, 'task_lists', id, { edit: true });

		switch (body.action) {
			case 'mark_all_pending': {
				const tasks = await database
					.updateTable('tasks')
					.set('completed', false)
					.where('listId', '=', id)
					.returningAll()
					.execute()
					.catch(withError('Could not update task list'));
				for (const task of tasks) await reminders.update(task);
				break;
			}
			case 'delete_completed':
				await database
					.deleteFrom('tasks')
					.where('listId', '=', id)
					.where('completed', '=', true)
					.executeTakeFirstOrThrow()
					.catch(withError('Could not update task list'));
				break;
		}

		return {};
	},
	async DELETE(request, { id }): AsyncResult<'DELETE', 'task_lists/:id'> {
		const { item, fromACL } = await authRequestForItem(request, 'task_lists', id, { manage: true });

		return Object.assign(
			await database
				.deleteFrom('task_lists')
				.where('id', '=', id)
				.returningAll()
				.executeTakeFirstOrThrow()
				.catch(withError('Could not delete task list')),
			{ isShared: fromACL, acl: item.acl }
		);
	},
});

addRoute({
	path: '/api/tasks/:id',
	params: { id: z.uuid() },
	async PATCH(request, { id }): AsyncResult<'PATCH', 'tasks/:id'> {
		const init = await parseBody(request, TaskInit.omit({ listId: true }));

		const task = await database
			.selectFrom('tasks')
			.select('listId')
			.where('id', '=', id)
			.executeTakeFirstOrThrow()
			.catch(withError('Could not get task'));

		await authRequestForItem(request, 'task_lists', task.listId, { edit: true });

		const updated = await database
			.updateTable('tasks')
			.set(init)
			.where('id', '=', id)
			.returningAll()
			.executeTakeFirstOrThrow()
			.catch(withError('Could not update task'));

		await reminders.update(updated);

		return updated;
	},
	async DELETE(request, { id }): AsyncResult<'DELETE', 'tasks/:id'> {
		const task = await database
			.selectFrom('tasks')
			.select('listId')
			.where('id', '=', id)
			.executeTakeFirstOrThrow()
			.catch(withError('Could not fetch task'));

		await authRequestForItem(request, 'task_lists', task.listId, { manage: true });

		const deleted = await database
			.deleteFrom('tasks')
			.where('id', '=', id)
			.returningAll()
			.executeTakeFirstOrThrow()
			.catch(withError('Could not delete task'));

		await reminders.cancel(id);

		return deleted;
	},
});
