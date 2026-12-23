import { fetchAPI } from '@axium/client/requests';

export async function load({ parent, params }) {
	await parent();

	const thread = await fetchAPI('GET', 'email/:id/thread', {}, params.id);

	return { thread, id: params.id, folder: params.folder };
}
