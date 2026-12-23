import '@axium/office/common';
import { layoutSession } from '@axium/client/user';
import { redirect } from '@sveltejs/kit';

export const ssr = false;

export async function load({ parent, url }) {
	const session = await layoutSession(parent);

	if (!session) redirect(307, `/login?after=${url.pathname}`);

	return { session };
}
