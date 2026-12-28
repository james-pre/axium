import { getConfig } from '@axium/core';
import { addTargetFilter } from '@axium/server/acl';
import { database, type Schema } from '@axium/server/database';
import { bindColumns, hexBytes, json, type WithColumns } from '@axium/server/db/columns';
import type { FromFile as FromSchemaFile } from '@axium/server/db/schema';
import * as jobs from '@axium/server/jobs';
import { withError } from '@axium/server/requests';
import { addObjectType as addSyncObjectType } from '@axium/server/sync';
import ByteSize from '@james-pre/byte-size';
import byteSize from '@james-pre/byte-size/zod';
import type { AliasedRawBuilder, ExpressionBuilder, ExpressionOrFactory, QueryCreator, SelectQueryBuilder, SqlBool } from 'kysely';
import { sql } from 'kysely';
import { jsonArrayFrom, jsonObjectFrom } from 'kysely/helpers/postgres';
import { rmSync } from 'node:fs';
import { join } from 'node:path/posix';
import type schema from '../../db.json';
import { StorageItemMetadata, type StorageStats } from '../common.js';
import '../polyfills.js';

const columns = {
	storage: {
		hash: hexBytes(),
		size: byteSize(),
		metadata: json(StorageItemMetadata.shape.metadata),
	},
};

bindColumns(columns);

declare module '@axium/server/database' {
	export interface Schema extends WithColumns<FromSchemaFile<typeof schema>, typeof columns> {}
}

addSyncObjectType('storage');

addTargetFilter('storage', (eb, table) => eb(`${table}.plugin`, 'is', null));

/**
 * Returns the current usage of the storage for a user.
 */
export async function getUserStats(userId: string): Promise<StorageStats> {
	const result = await database
		.selectFrom('storage')
		.where('userId', '=', userId)
		.select(eb => [
			eb.fn.countAll<number>().as('itemCount'),
			eb.fn.countAll<number>().filterWhere('type', '!=', 'inode/directory').as('fileCount'),
			eb.fn.sum('size').as('used'),
			eb.fn.max('modifiedAt').as('lastModified'),
			eb.fn.max('trashedAt').as('lastTrashed'),
		])
		.executeTakeFirstOrThrow();

	return {
		...result,
		used: ByteSize.from(result.used ?? 0),
		itemCount: Number(result.itemCount),
	};
}

export async function get(itemId: string): Promise<StorageItemMetadata> {
	return await database.selectFrom('storage').where('id', '=', itemId).selectAll().executeTakeFirstOrThrow();
}

/**
 * Recursively get all items from a set of "root" IDs. This does not include trashed items.
 */
export async function* getRecursive(
	this: { path: string } | { parents: Record<string, string> } | void,
	...ids: string[]
): AsyncGenerator<StorageItemMetadata & { path: string }> {
	const items = await database.selectFrom('storage').where('parentId', 'in', ids).where('trashedAt', 'is', null).selectAll().execute();

	for (const item of items) {
		const parent = this && ('parents' in this && item.parentId ? this.parents[item.parentId] : 'path' in this ? this.path : undefined);
		const path = parent ? parent + '/' + item.name : item.name;
		yield { ...item, path };
		if (item.type == 'inode/directory') yield* getRecursive.call({ path }, item.id);
	}
}

/**
 * Recursively get all item IDs from a set of "root" IDs. This includes trashed items.
 */
export async function* getRecursiveIds(...ids: string[]): AsyncGenerator<string> {
	const items = await database.selectFrom('storage').where('parentId', 'in', ids).select(['id', 'type']).execute();

	for (const item of items) {
		if (item.type != 'inode/directory') yield item.id;
		else yield* getRecursiveIds(item.id);
	}
}

export async function deleteRecursive(deleteSelf: boolean, ...itemId: string[]): Promise<void> {
	const toDelete = await Array.fromAsync(getRecursiveIds(...itemId)).catch(withError('Could not get items to delete'));

	if (deleteSelf) toDelete.push(...itemId);

	await database.deleteFrom('storage').where('id', 'in', itemId).returningAll().execute().catch(withError('Could not delete item'));

	for (const id of toDelete) rmSync(join(getConfig('@axium/storage').data, id), { force: true });
}

/** Permanently delete everything a user owns, along with what other users have in their folders */
export async function deleteOwnedBy(userId: string): Promise<void> {
	const items = await database
		.withRecursive('owned', qb =>
			qb
				.selectFrom('storage')
				.select('id')
				.where('userId', '=', userId)
				.union(qb.selectFrom('storage as child').innerJoin('owned', 'owned.id', 'child.parentId').select('child.id'))
		)
		.selectFrom('owned')
		.select('id')
		.execute();

	await database.deleteFrom('storage').where('userId', '=', userId).execute();

	for (const { id } of items) rmSync(join(getConfig('@axium/storage').data, id), { force: true });
}

/** Permanently delete trashed items matching a filter along with their contents, returning how many trashed items were deleted */
export async function deleteTrashed(filter: ExpressionOrFactory<Schema, 'storage', SqlBool>): Promise<number> {
	const trashed = await database.selectFrom('storage').select(['id', 'type']).where('trashedAt', 'is not', null).where(filter).execute();

	const directories = trashed.filter(item => item.type == 'inode/directory').map(item => item.id);
	const files = trashed.filter(item => item.type != 'inode/directory').map(item => item.id);

	if (directories.length) await deleteRecursive(false, ...directories);
	if (files.length) await deleteRecursive(true, ...files);

	return trashed.length;
}

/** Permanently delete items that have been in the trash longer than the configured duration */
export async function purgeTrash(): Promise<void> {
	const { trash_duration } = getConfig('@axium/storage');
	await deleteTrashed(eb => eb('trashedAt', '<', sql<Date>`now() - ${trash_duration.toString()}::interval`));
}

jobs.define('storage.trash', { every: { hours: 1 }, run: purgeTrash });

export interface ParentFromCTE {
	parentId: string | null;
	name: string;
	id: string;
	depth: number;
	/** Used when the parent query can return multiple rows */
	_baseId: string;
}

export interface DBParentsInsideCTE extends Schema {
	parents: { [k: string]: any };
}

export interface DBWithParentsCTE extends Schema {
	parents: ParentFromCTE;
}

export function parentsCTE(
	filter: ExpressionOrFactory<Schema, 'storage', SqlBool>
): (qb: QueryCreator<DBParentsInsideCTE>) => SelectQueryBuilder<DBWithParentsCTE, 'storage', ParentFromCTE> {
	return (qb: QueryCreator<DBParentsInsideCTE>): SelectQueryBuilder<DBWithParentsCTE, 'storage', ParentFromCTE> =>
		qb
			.selectFrom('storage')
			.select(['id as _baseId', 'id', 'name', 'parentId'])
			.select(eb => eb.lit(0).as('depth'))
			.where(filter)
			.unionAll(
				qb
					.selectFrom('storage as s')
					.innerJoin('parents as p', 's.id', 'p.parentId')
					.select(['p._baseId as _baseId', 's.id', 's.name', 's.parentId'])
					.select(eb => eb(eb.ref('p.depth'), '+', eb.lit(1)).as('depth'))
			);
}

export function withParents(
	eb: ExpressionBuilder<DBWithParentsCTE, 'storage'>
): AliasedRawBuilder<{ name: string; id: string }[], 'parents'> {
	return jsonArrayFrom(
		eb
			.selectFrom('parents')
			.select(['name', 'id'])
			.where('depth', '>', 0)
			.orderBy('depth', 'desc')
			.whereRef('parents._baseId', '=', 'storage.id')
	).as('parents');
}

/** Selects the devices that sync a folder as `devices`. */
export function withDevices(eb: ExpressionBuilder<Schema, 'storage_syncs'>) {
	return jsonArrayFrom(
		eb
			.selectFrom('storage_sync_devices')
			.selectAll('storage_sync_devices')
			.whereRef('storage_sync_devices.itemId', '=', 'storage_syncs.itemId')
	).as('devices');
}

/** Selects the settings and devices of synced folders as `sync`, which is `null` for other items. */
export function withSync(eb: ExpressionBuilder<Schema, 'storage'>) {
	return jsonObjectFrom(
		eb
			.selectFrom('storage_syncs')
			.select(['storage_syncs.rules', 'storage_syncs.hidden', 'storage_syncs.createdAt'])
			.select(withDevices)
			.whereRef('storage_syncs.itemId', '=', 'storage.id')
	)
		.$castTo<StorageItemMetadata['sync']>()
		.as('sync');
}

export async function getParents(itemId: string): Promise<{ id: string; name: string }[]> {
	const rows = await database
		.withRecursive(
			'parents',
			parentsCTE(eb => eb('id', '=', itemId))
		)
		.selectFrom('parents')
		.select(['name', 'id'])
		.where('depth', '>', 0)
		.orderBy('depth', 'desc')
		.execute();

	return rows;
}

export async function getTotalUse(): Promise<ByteSize> {
	const { size } = await database
		.selectFrom('storage')
		.select(eb => eb.fn.sum('size').as('size'))
		.executeTakeFirstOrThrow();

	return ByteSize.from(size ?? 0);
}
