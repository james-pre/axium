import { readySyncStore } from '@axium/client/web';
import { error, redirect } from '@sveltejs/kit';

export async function load({ parent, params, url }) {
	const { session, sync } = await parent();

	if (!session || !sync) redirect(307, '/login?after=' + url.pathname);

	await readySyncStore(sync);
	if (!sync.find('contacts', params.id)) await sync.pull();
	const contact = sync.find('contacts', params.id);
	if (!contact) error(404);

	return { session, sync, contact };
}
