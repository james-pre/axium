import { readySyncStore } from '@axium/client/web';
import { redirect } from '@sveltejs/kit';

export async function load({ parent }) {
	const { session, sync } = await parent();

	if (!session || !sync) redirect(307, '/login?after=/contacts/new');

	return { session, sync: await readySyncStore(sync) };
}
