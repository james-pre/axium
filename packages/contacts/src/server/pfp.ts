import { prepareImageUpload } from '@axium/server/api/images';
import { database } from '@axium/server/database';
import { error, withError } from '@axium/server/requests';
import { addRoute } from '@axium/server/routes';
import { sql } from 'kysely';
import ByteSize from '@james-pre/byte-size';
import * as z from 'zod';
import { checkContact } from './db.js';

async function getPicture(request: Request, id: string) {
	await checkContact(request, id);
	const picture = await database.selectFrom('contact_pictures').selectAll().where('contactId', '=', id).executeTakeFirst();
	return picture ?? error(404, 'Contact picture not found');
}

addRoute({
	path: '/raw/contacts/pfp/:id',
	params: { id: z.uuid() },
	async HEAD(request, { id }) {
		const pfp = await getPicture(request, id);

		return new Response(null, {
			headers: {
				'content-type': pfp.type,
				'content-length': pfp.data.length.toString(),
			},
		});
	},
	async GET(request, { id }) {
		const pfp = await getPicture(request, id);

		return new Response(pfp.data, {
			headers: {
				'content-type': pfp.type,
				'content-length': pfp.data.length.toString(),
			},
		});
	},
	async POST(request, { id }) {
		const userId = await checkContact(request, id);

		const { data, type } = await prepareImageUpload(
			request,
			{ enabled: true, max_size: ByteSize.from('500 KiB'), max_length: 500 },
			userId
		);

		const { isInsert } = await database
			.insertInto('contact_pictures')
			.values({ contactId: id, data, type })
			.onConflict(oc => oc.column('contactId').doUpdateSet({ data, type }))
			.returning(sql<boolean>`xmax = 0`.as('isInsert'))
			.executeTakeFirstOrThrow()
			.catch(withError('Failed to upload contact picture', 500));

		await database.updateTable('contacts').set({ updatedAt: new Date() }).where('id', '=', id).execute();

		return new Response(null, { status: isInsert ? 201 : 200 });
	},
	async DELETE(request, { id }) {
		await checkContact(request, id);

		const result = await database
			.deleteFrom('contact_pictures')
			.where('contactId', '=', id)
			.executeTakeFirst()
			.catch(withError('Failed to delete contact picture', 500));

		if (!result?.numDeletedRows) error(404, 'Contact picture not found');

		await database.updateTable('contacts').set({ updatedAt: new Date() }).where('id', '=', id).execute();

		return new Response(null, { status: 204 });
	},
});
