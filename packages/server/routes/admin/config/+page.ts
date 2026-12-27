import { fetchAPI } from '@axium/client/requests';

export async function load() {
	const [info, features] = await Promise.all([fetchAPI('GET', 'admin/config'), fetchAPI('GET', 'features')]);
	return { info, features };
}
