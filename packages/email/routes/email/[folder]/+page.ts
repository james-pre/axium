import { fetchAPI } from '@axium/client/requests';
import { isView, viewQuery } from '@axium/email/client';
import { redirect } from '@sveltejs/kit';

/** How many messages are loaded at once */
const pageSize = 50;

export async function load({ parent, params, url }) {
	const { folder } = params;
	if (!isView(folder)) redirect(307, '/email/inbox');

	const search = url.searchParams.get('search')?.trim() || undefined;
	const query = viewQuery(folder, search, url.searchParams.get('account') ?? undefined);

	const { session } = await parent();
	const emails = await fetchAPI('GET', 'users/:id/email', { ...query, limit: pageSize }, session.userId);

	return { emails, query, search, pageSize, folder };
}
