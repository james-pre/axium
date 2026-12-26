import { refreshAll } from '$app/navigation';
import { fetchAPI } from '@axium/client/requests';
import { addListener } from '@axium/client/socket';
import { layoutSession } from '@axium/client/user';
import { loadAccounts } from '@axium/email/client';
import '@axium/email/common';
import { redirect } from '@sveltejs/kit';

export const ssr = false;

addListener('email.received', () => void refreshAll());

export async function load({ parent, url, depends }) {
	depends('email:accounts');
	const account = url.searchParams.get('account') ?? undefined;
	const session = await layoutSession(parent).catch(() => null);
	if (!session) redirect(307, '/login?after=' + encodeURIComponent(url.pathname));

	const [settings, counts, accounts] = await Promise.all([
		fetchAPI('GET', 'users/:id/email/settings', {}, session.userId),
		fetchAPI('GET', 'users/:id/email/counts', { account }, session.userId),
		loadAccounts(session.userId),
	]);

	return { session, settings, counts, accounts, account };
}
