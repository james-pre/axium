import { redirect } from '@sveltejs/kit';

export function load({ url }): never {
	redirect(307, '/email/inbox' + url.search);
}
