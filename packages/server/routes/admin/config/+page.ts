import { fetchAPI } from '@axium/client/requests';

export async function load() {
	return { info: await fetchAPI('GET', 'admin/config') };
}
