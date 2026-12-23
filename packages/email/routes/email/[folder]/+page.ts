import { fetchAPI } from '@axium/client/requests';
import { emailFolders, type EmailFolder, type EmailListQuery } from '@axium/email/common';
import { redirect } from '@sveltejs/kit';
import { labelPrefix } from '../context.js';

/** How many messages are loaded at once */
const pageSize = 50;

function queryFor(folder: string, search?: string): Partial<EmailListQuery> {
	if (folder.startsWith(labelPrefix)) return { label: folder.slice(labelPrefix.length), search, conversations: true };
	if (folder == 'starred') return { starred: true, search, conversations: true };
	if (!emailFolders.includes(folder as EmailFolder)) redirect(307, '/email/inbox');

	// Searching covers every folder, except for ones that aren't searched otherwise
	const separate = folder == 'trash' || folder == 'spam' || folder == 'drafts';
	return { folder: search && !separate ? undefined : (folder as EmailFolder), search, conversations: folder != 'drafts' };
}

export async function load({ parent, params, url }) {
	const search = url.searchParams.get('search')?.trim() || undefined;
	const query = queryFor(params.folder, search);

	const { session } = await parent();
	const emails = await fetchAPI('GET', 'users/:id/email', { ...query, limit: pageSize }, session.userId);

	return { emails, query, search, pageSize, folder: params.folder };
}
