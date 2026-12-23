import '@axium/ai/common';
import { preferences } from '@axium/client';
import { fetchAPI } from '@axium/client/requests';
import { layoutSession } from '@axium/client/user';
import { redirect } from '@sveltejs/kit';

export const ssr = false;

export async function load({ parent, depends }) {
	depends('ai:conversations');

	const session = await layoutSession(parent);

	if (!session) redirect(307, '/login?after=/ai');

	const [conversations, models, aiPreferences, sandbox] = await Promise.all([
		fetchAPI('GET', 'users/:id/ai/conversations', {}, session.userId),
		fetchAPI('GET', 'ai/models'),
		preferences.get(session.userId, 'ai'),
		fetchAPI('GET', 'ai/sandbox'),
	]);

	return { session, conversations, models, preferences: aiPreferences, sandbox: sandbox.available };
}
