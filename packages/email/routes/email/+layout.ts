import { refreshAll } from '$app/navigation';
import { fetchAPI } from '@axium/client/requests';
import { addListener } from '@axium/client/socket';
import { currentSession } from '@axium/client/user';
import type { Session, User } from '@axium/core';
import '@axium/email/common';
import { redirect } from '@sveltejs/kit';

export const ssr = false;

addListener('email.received', () => void refreshAll());

export async function load({ parent, url }) {
	let { session }: { session?: (Session & { user: User }) | null } = await parent();

	session ||= await currentSession().catch(() => null);
	if (!session) redirect(307, '/login?after=' + encodeURIComponent(url.pathname));

	const [settings, counts] = await Promise.all([
		fetchAPI('GET', 'users/:id/email/settings', {}, session.userId),
		fetchAPI('GET', 'users/:id/email/counts', {}, session.userId),
	]);

	return { session, settings, counts };
}
