import { getDirectoryMetadata, getItemMetadata } from '@axium/storage/client';
import type { PageLoadEvent } from './$types';

export async function load({ params }: PageLoadEvent) {
	const item = await getItemMetadata(params.id, { parents: true });

	if (item.type != 'inode/directory') return { item };

	const items = await getDirectoryMetadata(item.id, { sync: true });

	return { item, items };
}
