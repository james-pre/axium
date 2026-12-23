import { layoutSession } from '@axium/client/user';

export const ssr = false;

export async function load({ parent }) {
	const session = await layoutSession(parent);

	return { session };
}
