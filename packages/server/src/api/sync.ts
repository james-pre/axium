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

		const diff = events.length ? sync.computeDiff(events) : { deleted: [], created: [], updated: [] };

		// Clients that want a type that isn't available get what they missed once it is
		const isComplete = !options.types || options.types.every(sync.hasObjectType);

		return { ...diff, index: isComplete ? index : options.since };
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
