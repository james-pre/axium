import { getConfig } from '@axium/core';
import { authRequestForItem, authSessionForItem, type SessionAndUser, type SessionInternal } from '@axium/server/auth';
import { database } from '@axium/server/database';
import { error, withError } from '@axium/server/requests';
import { UploadManager } from '@axium/server/uploads';
import { ByteSize, type ByteSizeLike } from '@james-pre/byte-size';
import { createHash } from 'node:crypto';
import { linkSync } from 'node:fs';
import { join } from 'node:path';
import * as z from 'zod';
import type { StorageItemInit, StorageItemMetadata } from '../common.js';
import '../polyfills.js';
import { defaultCASMime, getLimits } from './config.js';
import { deleteRecursive, getUserStats, parseItem } from './db.js';

export interface NewItemResult {
	existing?: { id: string };
	needsHashing?: boolean;
}

export const emptyHash = createHash('BLAKE2b512').digest();

export function useCAS(type: string) {
	const { cas } = getConfig('@axium/storage');

	return !!(
		cas.enabled &&
		type != 'inode/directory' &&
		(defaultCASMime.some(pattern => pattern.test(type)) || cas.include?.some(mime => type.match(mime)))
	);
}

/**
 * Throws if a user can not add a new item because of their limits.
 */
export async function checkLimits(userId: string, size: ByteSizeLike): Promise<void> {
	const [usage, limits] = await Promise.all([getUserStats(userId), getLimits(userId)]).catch(
		withError('Could not fetch usage and/or limits')
	);

	if (limits.user_items && usage.itemCount >= limits.user_items) error(409, 'Too many items');

	if (limits.user_size && usage.used.add(size) > limits.user_size) error(413, 'Not enough space');

	if (limits.item_size && ByteSize.from(size) > limits.item_size) error(413, 'File size exceeds maximum size');
}

export async function checkNewItem(init: StorageItemInit, session: SessionAndUser): Promise<NewItemResult> {
	const { size, type, hash } = init;

	const parentId = init.parentId
		? await z
				.uuid()
				.parseAsync(init.parentId)
				.catch(() => error(400, 'Invalid parent ID'))
		: null;

	if (parentId) await authSessionForItem('storage', parentId, { write: true }, session);

	await checkLimits(session.userId, size);

	const isDirectory = type == 'inode/directory';

	if (isDirectory && size > 0) error(400, 'Directories can not have content');

	if (parentId) {
		const conflict = await database
			.selectFrom('storage')
			.select(['id', 'type', 'trashedAt'])
			.where('parentId', '=', parentId)
			.where('name', '=', init.name)
			.executeTakeFirst()
			.catch(withError('Could not check for existing items'));

		if (conflict && !conflict.trashedAt) error(409, 'A file with that name already exists in this folder.');

		if (conflict) {
			await authSessionForItem('storage', conflict.id, { manage: true }, session, true);
			await deleteRecursive(conflict.type != 'inode/directory', conflict.id);
		}
	}

	if (!useCAS(type)) return {};

	if (!hash) return { needsHashing: true };

	const existing = await database
		.selectFrom('storage')
		.select('id')
		.where(eb => eb.and({ hash: Uint8Array.fromHex(hash), immutable: true }))
		.limit(1)
		.executeTakeFirst();

	return { existing };
}

export async function createNewItem(
	init: StorageItemInit & { plugin?: string },
	userId: string,
	writeContent?: (path: string) => void
): Promise<StorageItemMetadata> {
	const tx = await database.startTransaction().execute();

	const { data: dataDir } = getConfig('@axium/storage');

	const immutable = useCAS(init.type);

	try {
		const hash = typeof init.hash == 'string' ? Uint8Array.fromHex(init.hash) : null;

		const existing = immutable
			? await database
					.selectFrom('storage')
					.select('id')
					.where(eb => eb.and({ hash, immutable: true }))
					.limit(1)
					.executeTakeFirst()
			: null;

		const item = await tx
			.insertInto('storage')
			.values({
				...init,
				userId,
				immutable,
				hash,
			})
			.returningAll()
			.executeTakeFirstOrThrow()
			.then(parseItem)
			.catch(e => {
				if (!(e instanceof Error)) throw e;
				if (e.message.includes('unique_name_parentId') && e.message.includes('duplicate'))
					error(409, 'A file with that name already exists in this folder.');
				throw e;
			});

		const path = join(dataDir, item.id);

		if (existing) linkSync(join(dataDir, existing.id), path);
		else if (init.type != 'inode/directory') {
			if (!writeContent) error(501, 'Missing writeContent (this is a bug!)');
			writeContent(path);
		}

		await tx.commit().execute();
		return item;
	} catch (error: any) {
		await tx.rollback().execute();
		throw withError('Could not create item', 500)(error);
	}
}

export interface ItemUpdateCheckResult {
	item: StorageItemMetadata;
	session?: SessionInternal;
}

export async function checkItemUpdate(request: Request, itemId: string): Promise<ItemUpdateCheckResult> {
	const { item, session } = await authRequestForItem(request, 'storage', itemId, { write: true }, true);

	if (item.immutable) error(405, 'Item is immutable');
	if (item.type == 'inode/directory') error(409, 'Directories do not have content');
	if (item.trashedAt) error(410, 'Trashed items can not be changed');

	return { item: parseItem(item), session };
}

export async function finishItemUpdate(
	itemId: string,
	size: bigint,
	hash: Uint8Array<ArrayBuffer>,
	writeContent?: (path: string) => void,
	modifiedAt: Date = new Date()
): Promise<StorageItemMetadata> {
	const tx = await database.startTransaction().execute();

	const { data: dataDir } = getConfig('@axium/storage');

	const path = join(dataDir, itemId);

	try {
		const result = await tx
			.updateTable('storage')
			.where('id', '=', itemId)
			.set({ size, modifiedAt, hash })
			.returningAll()
			.executeTakeFirstOrThrow();

		if (!writeContent) error(501, 'Missing writeContent (this is a bug!)');
		writeContent(path);

		await tx.commit().execute();
		return parseItem(result);
	} catch (error: any) {
		await tx.rollback().execute();
		throw withError('Could not update item', 500)(error);
	}
}

export const uploads = new UploadManager<StorageItemInit, { itemId: string | null }>(() => getConfig('@axium/storage').upload);
