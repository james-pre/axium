import { checkACL, getConfig, type AsyncResult } from '@axium/core';
import * as acl from '@axium/server/acl';
import { audit } from '@axium/server/audit';
import { requireSession } from '@axium/server/auth';
import { database } from '@axium/server/database';
import { withError } from '@axium/server/requests';
import { addRoute } from '@axium/server/routes';
import { error } from '@sveltejs/kit';
import { createHash } from 'node:crypto';
import { unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path/posix';
import { decodeUTF8 } from 'utilium';
import * as z from 'zod';
import { StorageBatchUpdate, type StorageItemMetadata } from '../common.js';
import { getLimits } from './config.js';
import { getRecursiveIds, getUserStats, parseItem } from './db.js';

addRoute({
	path: '/api/storage/batch',
	async POST(req): AsyncResult<'POST', 'storage/batch'> {
		const {
			batch: { enabled },
			data: dataDir,
		} = getConfig('@axium/storage');

		if (!enabled) error(503, 'Batch updates are disabled');

		const { userId, user } = await requireSession(req);

		const [usage, limits] = await Promise.all([getUserStats(userId), getLimits(userId)]).catch(
			withError('Could not fetch usage and/or limits')
		);

		const batchHeaderSize = Number(req.headers.get('x-batch-header-size'));
		if (!Number.isSafeInteger(batchHeaderSize) || batchHeaderSize < 2) error(400, 'Invalid or missing header, X-Batch-Header-Size');

		const size = BigInt(req.headers.get('content-length') || '-1');
		if (size < 0n) error(411, 'Missing or invalid content length header');

		const raw = await req.bytes();

		if (raw.byteLength - batchHeaderSize > size) {
			await audit('storage_size_mismatch', userId, { item: null });
			error(400, 'Content length does not match size header');
		}

		if (req.headers.get('content-type') != 'x-axium/storage-batch') error(415, 'Invalid content type, expected x-axium/storage-batch');

		let header: StorageBatchUpdate;
		try {
			const text = decodeUTF8(raw.subarray(0, batchHeaderSize));
			header = StorageBatchUpdate.parse(JSON.parse(text));
		} catch (e: any) {
			error(400, e instanceof z.core.$ZodError ? z.prettifyError(e) : 'invalid batch header');
		}

		const deletedIds = new Set(header.deleted);
		const changedIds = new Set(Object.keys(header.content));

		for (const id of [...Object.keys(header.metadata), ...changedIds]) {
			if (deletedIds.has(id)) error(400, 'Item cannot be updated and deleted in the same batch: ' + id);
		}

		// checkAuthForItem but optimized to not re-fetch the session and also only run one DB query

		const requestedIds = new Set([...deletedIds, ...Object.keys(header.metadata), ...changedIds]);

		const items = await database
			.selectFrom('storage')
			.selectAll()
			.where('id', 'in', [...requestedIds])
			.where(acl.filterTarget('storage'))
			.select(acl.from('storage', { filterByUser: user }))
			.$castTo<acl.WithACL<'storage'>>()
			.execute()
			.catch(withError('Item(s) not found', 404));

		if (items.length != requestedIds.size) error(404, 'Item(s) not found');

		for (const item of items) {
			if (changedIds.has(item.id)) {
				// Extra checks for content changes

				if (item.immutable) error(409, 'Item is immutable and cannot be modified: ' + item.id);
				if (item.type == 'inode/directory') error(409, 'Directories do not have content');
				if (item.trashedAt) error(410, 'Trashed items can not be changed');

				if (limits.item_size && size > limits.item_size * 1_000_000) error(413, 'Item size exceeds maximum size: ' + item.id);
			}

			if (userId == item.userId) continue;

			if (!item.acl || !item.acl.length) error(403, 'Missing permission for item: ' + item.id);

			checkACL(item.acl, changedIds.has(item.id) ? { write: true } : { manage: true });

			error(403, 'Missing permission for item: ' + item.id);
		}

		if (
			limits.user_size &&
			(usage.usedBytes + size - items.reduce((sum, item) => sum + item.size, 0n)) / 1_000_000n >= limits.user_size
		)
			error(413, 'Not enough space');

		const tx = await database.startTransaction().execute();

		const results = new Map<string, StorageItemMetadata>();

		try {
			for (const [itemId, { offset, size }] of Object.entries(header.content)) {
				const content = raw.subarray(offset, offset + size);
				const hash = createHash('BLAKE2b512').update(content).digest();

				const result = await tx
					.updateTable('storage')
					.where('id', '=', itemId)
					.set({ size: BigInt(size), modifiedAt: new Date(), hash })
					.returningAll()
					.executeTakeFirstOrThrow();

				writeFileSync(join(dataDir, result.id), content);

				await tx.commit().execute();
				results.set(itemId, parseItem(result));
			}

			const toDelete = await Array.fromAsync(getRecursiveIds(...header.deleted)).catch(
				withError('Could not get items to delete', 500)
			);

			const deleted = await tx.deleteFrom('storage').where('id', 'in', header.deleted).returningAll().execute();
			for (const id of toDelete) unlinkSync(join(dataDir, id));
			for (const item of deleted) results.set(item.id, parseItem(item));

			for (const [itemId, update] of Object.entries(header.metadata)) {
				const values: Partial<Pick<StorageItemMetadata, 'trashedAt' | 'userId' | 'name'>> = {};
				if ('trash' in update) values.trashedAt = update.trash ? new Date() : null;
				if ('owner' in update) values.userId = update.owner;
				if ('name' in update) values.name = update.name;

				if (!Object.keys(values).length) error(400, 'No valid fields to update: ' + itemId);

				const updated = await tx
					.updateTable('storage')
					.where('id', '=', itemId)
					.set(values)
					.returningAll()
					.executeTakeFirstOrThrow()
					.catch(withError('Could not update item: ' + itemId));

				results.set(itemId, parseItem(updated));
			}
		} catch (error: any) {
			await tx.rollback().execute();
			throw withError('Could not update item', 500)(error);
		}

		return results.values().toArray();
	},
});
