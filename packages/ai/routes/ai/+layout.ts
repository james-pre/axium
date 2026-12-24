import { syncedTypes } from '@axium/ai/client/sync';
import '@axium/ai/common';
import { preferences } from '@axium/client';
import { fetchAPI } from '@axium/client/requests';
import { layoutSession } from '@axium/client/user';
import { readySyncStore, savedSyncStore } from '@axium/client/web';
import { redirect } from '@sveltejs/kit';

export const ssr = false;

export async function load({ parent, depends }) {
	depends('ai:setup');

	const session = await layoutSession(parent);

	if (!session) redirect(307, '/login?after=/ai');

	const [sync, models, aiPreferences, sandbox] = await Promise.all([
		readySyncStore(savedSyncStore(session.userId, syncedTypes)),
		fetchAPI('GET', 'ai/models'),
		preferences.get(session.userId, 'ai'),
		fetchAPI('GET', 'ai/sandbox'),
	]);

	return { session, sync, models, preferences: aiPreferences, sandbox: sandbox.available };
}
