import type { AsyncResult } from '@axium/core';
import { getConfig } from '@axium/core';
import { requireSession } from '@axium/server/auth';
import { error, parseBody, parseSearch, withError } from '@axium/server/requests';
import { addRoute } from '@axium/server/routes';
import { readFile } from 'node:fs/promises';
import * as z from 'zod';
import { KinoMediaTarget, KinoSubtitlesInit } from '../../common.js';
import * as subtitles from '../subtitles.js';

const params = { id: z.uuid() };

addRoute({
	path: '/api/kino/audio',
	async GET(request): AsyncResult<'GET', 'kino/audio'> {
		await requireSession(request);
		return subtitles.listAudio(parseSearch(request, KinoMediaTarget));
	},
});

addRoute({
	path: '/api/kino/subtitles',
	async GET(request): AsyncResult<'GET', 'kino/subtitles'> {
		await requireSession(request);
		return await subtitles.list(parseSearch(request, KinoMediaTarget));
	},
	async PUT(request): AsyncResult<'PUT', 'kino/subtitles'> {
		const { user, userId } = await requireSession(request);
		if (!getConfig('@axium/kino').allow_user_uploads && !user.isAdmin) error(403, 'Only administrators can add subtitles');

		const init = await parseBody(request, KinoSubtitlesInit);
		if (!(await subtitles.isUploaded(init.target))) error(404, 'This has not been uploaded');
		return await subtitles.add(init, userId).catch(withError('Could not read the subtitles', 400));
	},
});

addRoute({
	path: '/api/kino/subtitles/:id',
	params,
	async DELETE(request, { id }): AsyncResult<'DELETE', 'kino/subtitles/:id'> {
		const { user, userId } = await requireSession(request);
		const found = await subtitles.find(id);
		if (!found) error(404, 'These subtitles do not exist');
		if (found.userId != userId && !user.isAdmin) error(403, 'Only administrators can delete subtitles others added');
		await subtitles.remove(id, found.target);
		return {};
	},
});

addRoute({
	path: '/raw/kino/subtitles/:id',
	params,
	async GET(request, { id }) {
		await requireSession(request);
		const found = await subtitles.find(id);
		if (!found?.available) error(404, 'These subtitles do not exist');
		const content = await readFile(subtitles.subtitlesPath(found.target, id)).catch(
			withError('The file for these subtitles is missing', 404)
		);
		return new Response(content, { headers: { 'Content-Type': 'text/vtt; charset=utf-8', 'Cache-Control': 'private, max-age=86400' } });
	},
});
