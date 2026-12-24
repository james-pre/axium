import type { AsyncResult } from '@axium/core';
import { getConfig } from '@axium/core/plugins';
import { authRequestForItem, checkAuthForUser } from '@axium/server/auth';
import { database } from '@axium/server/database';
import { error, parseBody, withError } from '@axium/server/requests';
import { addRoute } from '@axium/server/routes';
import type {} from '@axium/storage/server/db';
import { checkNewItem, createNewItem } from '@axium/storage/server/item';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path/posix';
import * as z from 'zod';
import { AttachFiles, SaveToFiles, type Attachment } from '../common.js';
import { checkAttachmentSize } from '../server/attachments.js';
import { addAttachment, attachmentsChanged } from '../server/mailbox.js';
import { cleanContentType, cleanFilename } from '../server/receive.js';

addRoute({
	path: '/api/email/:id/files',
	params: { id: z.uuid() },
	async PUT(request, { id }): AsyncResult<'PUT', 'email/:id/files'> {
		const { items } = await parseBody(request, AttachFiles);

		const draft = await database
			.selectFrom('emails')
			.select('userId')
			.where('id', '=', id)
			.where('folder', '=', 'drafts')
			.executeTakeFirstOrThrow()
			.catch(withError('Draft does not exist', 404));
		await checkAuthForUser(request, draft.userId);

		const attachments: Attachment[] = [];

		for (const itemId of items) {
			const { item } = await authRequestForItem(request, 'storage', itemId, { read: true }, true);
			if (item.type == 'inode/directory') error(400, 'Folders can not be attached');
			if (item.trashedAt) error(410, 'Files in trash can not be attached');
			await checkAttachmentSize(id, Number(item.size));

			attachments.push(
				await addAttachment(database, id, {
					filename: cleanFilename(item.name),
					contentType: cleanContentType(item.type),
					inline: false,
					content: new Uint8Array(await readFile(join(getConfig('@axium/storage').data, item.id))),
				}).catch(withError('Could not attach file'))
			);
		}

		await attachmentsChanged(id);
		return attachments;
	},
});

addRoute({
	path: '/api/email/:id/attachments/:attachmentId/file',
	params: { id: z.uuid(), attachmentId: z.uuid() },
	async PUT(request, { id, attachmentId }): AsyncResult<'PUT', 'email/:id/attachments/:attachmentId/file'> {
		const { parentId = null } = await parseBody(request, SaveToFiles);

		const attachment = await database
			.selectFrom('email_attachments')
			.innerJoin('emails', 'emails.id', 'email_attachments.emailId')
			.select(['userId', 'filename', 'contentType'])
			.where('email_attachments.id', '=', attachmentId)
			.where('emails.id', '=', id)
			.executeTakeFirstOrThrow()
			.catch(withError('Attachment does not exist', 404));
		const session = await checkAuthForUser(request, attachment.userId);

		const { content } = await database
			.selectFrom('email_attachments')
			.select('content')
			.where('id', '=', attachmentId)
			.executeTakeFirstOrThrow()
			.catch(withError('Attachment does not exist', 404));

		const init = {
			name: attachment.filename,
			type: attachment.contentType,
			size: BigInt(content.byteLength),
			hash: createHash('BLAKE2b512').update(content).digest('hex'),
			parentId,
		};
		await checkNewItem(init, session);

		const item = await createNewItem(init, attachment.userId, path => writeFileSync(path, content));
		return { itemId: item.id };
	},
});
