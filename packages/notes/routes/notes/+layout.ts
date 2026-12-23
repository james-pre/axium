import { connect } from '@axium/client/socket';
import { schemas } from '@axium/client/sync';
import { layoutSession } from '@axium/client/user';
import { Note } from '@axium/notes/common';

schemas.set('notes', Note);

export const ssr = false;

export async function load({ parent }) {
	const session = await layoutSession(parent);

	if (session) await connect().catch(() => null);

	return { session };
}
