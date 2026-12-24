import { fetchAPI } from '@axium/client/requests';
import { syncStoreWith } from '@axium/client/web';

export async function load({ params, parent }) {
	const { sync } = await parent();
	const id = params.id!;

	return { id, sync: await syncStoreWith(sync, 'task_lists', id, () => fetchAPI('GET', 'task_lists/:id', {}, id)) };
}
