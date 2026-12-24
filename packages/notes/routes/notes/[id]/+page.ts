import { fetchAPI } from '@axium/client/requests';
import { syncStoreWith } from '@axium/client/web';

export async function load({ params, parent }) {
	const { sync } = await parent();
	const id = params.id!;

	return { id, sync: await syncStoreWith(sync, 'notes', id, () => fetchAPI('GET', 'notes/:id', {}, id)) };
}
