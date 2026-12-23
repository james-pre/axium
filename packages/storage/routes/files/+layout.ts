import { text } from '@axium/client';
import { connect } from '@axium/client/socket';
import { schemas } from '@axium/client/sync';
import { layoutSession } from '@axium/client/user';
import { StorageItemMetadata } from '@axium/storage/common';

schemas.set('storage', StorageItemMetadata);

export const ssr = false;

export async function load({ route, parent }) {
	const session = await layoutSession(parent);

	if (session) await connect().catch(() => null);

	const tabs = [
		{
			name: text('page.files.tab.files'),
			href: '/files',
			icon: 'folders',
			active: route.id.endsWith('/files/[id]') || route.id.endsWith('/files'),
		},
		{ name: text('page.files.tab.trash'), href: '/files/trash', icon: 'trash', active: route.id.endsWith('/files/trash') },
		{ name: text('page.files.tab.shared'), href: '/files/shared', icon: 'user-group', active: route.id.endsWith('/files/shared') },
		{ name: text('page.files.tab.synced'), href: '/files/synced', icon: 'arrows-rotate', active: route.id.endsWith('/files/synced') },
		{
			name: text('page.files.tab.settings'),
			href: '/files/settings',
			icon: 'gear-complex',
			active: route.id.endsWith('/files/settings'),
		},
		{ href: '/files/usage', icon: 'chart-pie-simple', active: route.id.endsWith('/files/usage'), mobile: true },
	] as const;

	return { session, tabs };
}
