import { text } from '@axium/client';
import type { Tab } from '@axium/client/components/SidebarLayout';
import { layoutSession } from '@axium/client/user';
import { offlineFiles, savedChangeQueue } from '@axium/client/web';
import { browserFiles } from '@axium/kino/browser_files';
import { queueViews } from '@axium/kino/client';
import { offline } from '@axium/kino/offline';
import { debug, errorText } from 'ioium';

export const ssr = false;

export async function load({ route, parent }) {
	const session = await layoutSession(parent);

	if (session) {
		queueViews(savedChangeQueue(session.userId, 'kino'));
		browserFiles()
			.then(files => files && offline.use(files))
			.catch(error => debug('Kino: could not open the files in this browser: ' + errorText(error)));
	}

	const id = route.id || '';

	const tabs = [
		{ name: text('kino.tab.home'), href: '/kino', icon: 'house', active: id.endsWith('/kino') },
		{ name: text('kino.tab.movies'), href: '/movies', icon: 'film', active: id.includes('/movies') },
		{ name: text('kino.tab.tv'), href: '/tv', icon: 'tv', active: id.includes('/tv') },
		...(offlineFiles.canKeep()
			? [
					{
						name: text('kino.tab.offline'),
						href: '/kino/offline',
						icon: 'circle-arrow-down' as const,
						active: id.endsWith('/kino/offline'),
					},
				]
			: []),
		{ name: text('kino.tab.stats'), href: '/kino/stats', icon: 'chart-simple', active: id.endsWith('/kino/stats') },
	] satisfies Tab[];

	return { session, tabs };
}
