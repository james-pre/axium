import type { AsyncResult } from '@axium/core';
import { requireSession } from '@axium/server/auth';
import { error, parseBody } from '@axium/server/requests';
import { addRoute } from '@axium/server/routes';
import { KinoMediaTarget } from '../../common.js';
import * as remux from '../remux.js';

addRoute({
	path: '/api/kino/remux',
	async GET(request): AsyncResult<'GET', 'kino/remux'> {
		const { user } = await requireSession(request);
		if (!user.isAdmin) error(403, 'Only administrators can see failed remuxes');
		return await remux.listFailed();
	},
	async POST(request): AsyncResult<'POST', 'kino/remux'> {
		const { user } = await requireSession(request);
		if (!user.isAdmin) error(403, 'Only administrators can retry remuxes');

		const target = await parseBody(request, KinoMediaTarget);
		if (!(await remux.retry(target))) error(404, 'There is no failed remux for this');
		return {};
	},
});
