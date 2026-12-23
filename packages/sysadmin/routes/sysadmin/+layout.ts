import { connect } from '@axium/client/socket';
import { layoutSession } from '@axium/client/user';

export const ssr = false;

export async function load({ parent }) {
	const session = await layoutSession(parent);

	if (!session) {
		window.location.href = '/login?after=/sysadmin';
		throw 'Missing session, redirecting to login';
	}

	await connect();

	const { user } = session;

	return { session, user };
}
