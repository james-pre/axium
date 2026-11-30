import type { AsyncResult } from '@axium/core/api';
import { requireSession } from '@axium/server/auth';
import { error, withError } from '@axium/server/requests';
import { addRoute } from '@axium/server/routes';
import * as z from 'zod';
import * as tools from '../../tools.js';

addRoute({
	path: '/api/ai/approvals/:key',
	params: { key: z.string().min(1).max(200) },
	async GET(request, { key }): AsyncResult<'GET', 'ai/approvals/:key'> {
		const { userId } = await requireSession(request);
		const info = await tools.approvalInfo(key, userId).catch(withError('Could not load the choices', 502));
		return info ?? error(404, `No tool or tool group is named "${key}"`);
	},
});
