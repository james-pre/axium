import type { AsyncResult } from '@axium/core';
import { SyncInitOptions, SyncOptions } from '@axium/core';
import { requireSession } from '../auth.js';
import { parseSearch } from '../requests.js';
import { addRoute } from '../routes.js';
import * as sync from '../sync.js';

addRoute({
	path: '/api/sync',
	async GET(req): AsyncResult<'GET', 'sync'> {
		const options = parseSearch(req, SyncOptions);

		const session = await requireSession(req);

		const index = await sync.getCurrentIndex();

		const events = await sync.getEvents(session.user, { ...options, until: index });

		return events.length ? { ...sync.computeDiff(events), index } : { deleted: [], created: [], updated: [], index };
	},
});

addRoute({
	path: '/api/sync/init',
	async GET(req): AsyncResult<'GET', 'sync/init'> {
		const { types } = parseSearch(req, SyncInitOptions);

		const session = await requireSession(req);

		// Changes made while getting the objects have to come after the index
		const index = await sync.getCurrentIndex();
		const objects = await sync.getInit(session.user, types);

		return { objects, index };
	},
});

addRoute({
	path: '/api/sync/metadata',
	async GET(): AsyncResult<'GET', 'sync/metadata'> {
		const index = await sync.getCurrentIndex();
		return { index };
	},
});
