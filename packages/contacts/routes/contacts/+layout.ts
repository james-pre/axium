import { layoutSession } from '@axium/client/user';
import { savedSyncStore } from '@axium/client/web';
import { syncedTypes } from '@axium/contacts/client/sync';

export const ssr = false;

export async function load({ parent }) {
	const session = await layoutSession(parent);

	return { session, sync: session && savedSyncStore(session.userId, syncedTypes) };
}
