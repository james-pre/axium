import { refreshAll } from '$app/navigation';
import { fetchAPI } from '@axium/client/requests';
import { addListener } from '@axium/client/socket';
import { layoutSession } from '@axium/client/user';
import '@axium/email/common';
import { redirect } from '@sveltejs/kit';

export const ssr = false;

addListener('email.received', () => void refreshAll());

export async function load({ parent, url }) {
	const session = await layoutSession(parent).catch(() => null);
	if (!session) redirect(307, '/login?after=' + encodeURIComponent(url.pathname));

	const [settings, counts] = await Promise.all([
		fetchAPI('GET', 'users/:id/email/settings', {}, session.userId),
		fetchAPI('GET', 'users/:id/email/counts', {}, session.userId),
	]);

	return { session, settings, counts };
}
