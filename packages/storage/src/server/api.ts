import type { AsyncResult, Result } from '@axium/core';
import { getConfig } from '@axium/core/plugins';
import * as acl from '@axium/server/acl';
import { authRequestForItem, checkAuthForUser, requireSession } from '@axium/server/auth';
import { database, type Schema } from '@axium/server/database';
import { error, json, parseBody, parseSearch, withError } from '@axium/server/requests';
import { addRoute } from '@axium/server/routes';
import { expressionBuilder } from 'kysely';
import { writeFileSync } from 'node:fs';
import { pick } from 'utilium';
import * as z from 'zod';
import type { StorageItemMetadata } from '../common.js';
import {
	batchFormatVersion,
	GetDirectoryOptions,
	GetItemOptions,
	StorageContentUpdate,
	StorageItemInit,
	StorageItemUpdate,
	syncProtocolVersion,
	UserStorageOptions,
} from '../common.js';
import '../polyfills.js';
import { getLimits } from './config.js';
import {
	deleteRecursive,
	deleteTrashed,
	getParents,
	getRecursive,
	getUserStats,
	parentsCTE,
	parseItem,
	withParents,
	withSync,
} from './db.js';
import { checkItemUpdate, checkNewItem, createNewItem, emptyHash, finishItemUpdate, uploads } from './item.js';

addRoute({
	path: '/api/storage',
	OPTIONS(): Result<'OPTIONS', 'storage'> {
		return {
			...pick(getConfig('@axium/storage'), 'batch', 'max_transfer_size'),
			syncProtocolVersion,
			batchFormatVersion,
		};
	},
	async PUT(request): Promise<Response> {
		type R = Result<'PUT', 'storage'>;

		const session = await requireSession(request);

		const init = await parseBody(request, StorageItemInit);
		if (!init.size && init.type != 'inode/directory') init.hash = emptyHash.toHex();

		const { existing } = await checkNewItem(init, session);

		if (existing || !init.size) {
			const item = await createNewItem(init, session.userId, path => writeFileSync(path, ''));
			return json({ status: 'created', item } satisfies R, { status: 201 });
		}

		return json(
			{
				...pick(getConfig('@axium/storage'), 'batch', 'max_transfer_size'),
				status: 'accepted',
				token: uploads.start(init, session, { itemId: null }),
			} satisfies R,
			{ status: 202 }
		);
	},
});

addRoute({
	path: '/api/storage/item/:id',
	params: { id: z.uuid() },
	async GET(request, { id: itemId }): AsyncResult<'GET', 'storage/item/:id'> {
		const options = parseSearch(request, GetItemOptions);

		const { item } = await authRequestForItem(request, 'storage', itemId, { read: true }, true);

		const result = parseItem(item);

		if (options.parents) result.parents = await getParents(itemId);

		return result;
	},
	async PATCH(request, { id: itemId }): AsyncResult<'PATCH', 'storage/item/:id'> {
		const body = await parseBody(request, StorageItemUpdate);

		await authRequestForItem(request, 'storage', itemId, { manage: true }, true);

		const values: Partial<Pick<StorageItemMetadata, 'trashedAt' | 'userId' | 'name' | 'parentId'>> = {};
		if ('trash' in body) values.trashedAt = body.trash ? new Date() : null;
		if ('owner' in body) values.userId = body.owner;
		if ('name' in body) values.name = body.name;
		if ('parentId' in body) {
			if (body.parentId === itemId) error(400, 'An item can not be moved into itself');

			if (body.parentId) {
				const { item: target } = await authRequestForItem(request, 'storage', body.parentId, { write: true }, true);
				if (target.type != 'inode/directory') error(400, 'Items can only be moved into folders');

				for (const ancestor of await getParents(body.parentId))
					if (ancestor.id == itemId) error(400, 'An item can not be moved into its own descendant');
			}

			values.parentId = body.parentId;
		}

		if (!Object.keys(values).length) error(400, 'No valid fields to update');

		return await database
			.updateTable('storage')
			.where('id', '=', itemId)
			.set(values)
			.returningAll()
			.executeTakeFirstOrThrow()
			.then(parseItem)
			.catch(withError('Could not update item'));
	},
	async POST(request, { id: itemId }): Promise<Response> {
		type R = Result<'POST', 'storage/item/:id'>;

		const { size, modifiedAt } = await parseBody(request, StorageContentUpdate);

		const { item, session } = await checkItemUpdate(request, itemId);

		if (!session) error(401, 'You must be logged in to change file contents');

		if (!size) {
			const item = await finishItemUpdate(itemId, 0n, emptyHash, path => writeFileSync(path, ''), modifiedAt);
			return json({ status: 'created', item } satisfies R, { status: 201 });
		}

		return json(
			{
				...pick(getConfig('@axium/storage'), 'batch', 'max_transfer_size'),
				status: 'accepted',
				token: uploads.start({ ...pick(item, 'name', 'type', 'parentId'), size, modifiedAt }, session, { itemId }),
			} satisfies R,
			{ status: 202 }
		);
	},
	async DELETE(request, { id: itemId }): AsyncResult<'DELETE', 'storage/item/:id'> {
		const auth = await authRequestForItem(request, 'storage', itemId, { manage: true }, true);
		const item = parseItem(auth.item);

		await deleteRecursive(item.type != 'inode/directory', itemId);

		return item;
	},
});

addRoute({
	path: '/api/storage/directory/:id',
	params: { id: z.uuid() },
	async GET(request, { id: itemId }): AsyncResult<'GET', 'storage/directory/:id'> {
		const options = parseSearch(request, GetDirectoryOptions);

		const { item } = await authRequestForItem(request, 'storage', itemId, { read: true }, true);

		if (item.type != 'inode/directory') error(409, 'Item is not a directory');

		const items = await database
			.selectFrom('storage')
			.select(acl.from('storage'))
			.$if(!!options.sync, qb => qb.select(withSync))
			.where('parentId', '=', itemId)
			.where('trashedAt', 'is', null)
			.selectAll()
			.execute();

		return items.map(parseItem);
	},
});

addRoute({
	path: '/api/storage/directory/:id/recursive',
	params: { id: z.uuid() },
	async GET(request, { id: itemId }): AsyncResult<'GET', 'storage/directory/:id/recursive'> {
		const { item } = await authRequestForItem(request, 'storage', itemId, { read: true }, true);

		if (item.type != 'inode/directory') error(409, 'Item is not a directory');

		const items = await Array.fromAsync(getRecursive(itemId)).catch(withError('Could not get some directory items'));
		return items;
	},
});

addRoute({
	path: '/api/users/:id/storage',
	params: { id: z.uuid() },
	async OPTIONS(request, { id: userId }): AsyncResult<'OPTIONS', 'users/:id/storage'> {
		await checkAuthForUser(request, userId);

		const [stats, limits] = await Promise.all([getUserStats(userId), getLimits(userId)]).catch(withError('Could not fetch data'));

		return Object.assign(stats, { limits });
	},
	async GET(request, { id: userId }): AsyncResult<'GET', 'users/:id/storage'> {
		const { sort } = parseSearch(request, UserStorageOptions);

		await checkAuthForUser(request, userId);

		const [items, stats, limits] = await Promise.all([
			database
				.selectFrom('storage')
				.selectAll()
				.select(acl.from('storage'))
				.where('userId', '=', userId)
				.where('trashedAt', 'is', null)
				.where(acl.filterTarget('storage'))
				.$if(!!sort, qb => qb.orderBy(sort!.by, sort!.descending ? 'desc' : 'asc'))
				.execute(),
			getUserStats(userId),
			getLimits(userId),
		]).catch(withError('Could not fetch data'));

		return Object.assign(stats, { limits, items: items.map(parseItem) });
	},
});

addRoute({
	path: '/api/users/:id/storage/usage',
	params: { id: z.uuid() },
	async GET(request, { id: userId }): AsyncResult<'GET', 'users/:id/storage/usage'> {
		await checkAuthForUser(request, userId);

		const eb = expressionBuilder<Schema, 'storage'>();
		const matching = eb.and([
			eb('userId', '=', userId),
			eb('trashedAt', 'is', null),
			eb('size', '>', 0n),
			acl.filterTarget('storage')(eb),
		]);

		const [items, stats, limits] = await Promise.all([
			database
				.withRecursive('parents', parentsCTE(matching))
				.selectFrom('storage')
				.selectAll('storage')
				.select(acl.from('storage'))
				.select(withParents)
				.where(matching)
				.orderBy('size', 'desc')
				.limit(100)
				.execute(),
			getUserStats(userId),
			getLimits(userId),
		]).catch(withError('Could not fetch data'));

		return Object.assign(stats, { limits, items: items.map(parseItem) });
	},
});

addRoute({
	path: '/api/users/:id/storage/root',
	params: { id: z.uuid() },
	async GET(request, { id: userId }): AsyncResult<'GET', 'users/:id/storage/root'> {
		const options = parseSearch(request, GetDirectoryOptions);

		await checkAuthForUser(request, userId);

		const items = await database
			.selectFrom('storage')
			.selectAll()
			.select(acl.from('storage'))
			.$if(!!options.sync, qb => qb.select(withSync))
			.where('userId', '=', userId)
			.where('trashedAt', 'is', null)
			.where('parentId', 'is', null)
			.where(acl.filterTarget('storage'))
			.execute()
			.catch(withError('Could not get storage items'));

		return items.map(parseItem);
	},
});

addRoute({
	path: '/api/users/:id/storage/shared',
	params: { id: z.uuid() },
	async GET(request, { id: userId }): AsyncResult<'GET', 'users/:id/storage/shared'> {
		const { user } = await checkAuthForUser(request, userId);

		const items = await database
			.selectFrom('storage as item')
			.selectAll('item')
			.select(acl.from('storage', { alias: 'item' }))
			.where('trashedAt', 'is', null)
			.where(acl.existsIn('storage', user, { alias: 'item' }))
			.where(eb => eb.not(acl.existsIn('storage', user, { alias: 'item', itemId: 'parentId' })))
			.where('userId', '!=', userId)
			.execute()
			.catch(withError('Could not get storage items'));

		return items.map(parseItem);
	},
});

addRoute({
	path: '/api/users/:id/storage/trash',
	params: { id: z.uuid() },
	async GET(request, { id: userId }): AsyncResult<'GET', 'users/:id/storage/trash'> {
		await checkAuthForUser(request, userId);

		const items = await database
			.selectFrom('storage')
			.selectAll()
			.where('userId', '=', userId)
			.where('trashedAt', 'is not', null)
			.execute()
			.catch(withError('Could not get trash'));

		return items.map(parseItem);
	},
	async DELETE(request, { id: userId }): AsyncResult<'DELETE', 'users/:id/storage/trash'> {
		await checkAuthForUser(request, userId);

		return await deleteTrashed(eb => eb('userId', '=', userId)).catch(withError('Could not clear trash'));
	},
});
