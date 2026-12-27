import { text } from '@axium/client';
import { fetchAPI } from '@axium/client/requests';
import { error } from '@sveltejs/kit';

export async function load({ params }) {
	const plugins = await fetchAPI('GET', 'admin/plugins');
	const plugin = plugins.find(plugin => plugin.name == params.name);
	if (!plugin) error(404, text('page.admin.plugins.not_found'));

	return { plugin };
}
