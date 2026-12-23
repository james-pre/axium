import { getConfig } from '@axium/core';
import { count } from '@axium/server/database';
import { mkdirSync } from 'node:fs';
import '../common.js';
import './api/downloads.js';
import './api/metadata.js';
import './api/raw.js';
import './api/remux.js';
import './api/search.js';
import './api/stats.js';
import './api/subtitles.js';
import './api/upload.js';
import './api/views.js';
import * as downloads from './downloads.js';
import './images.js';
import * as subtitles from './subtitles.js';

export async function load() {
	const { data_dir, images } = getConfig('@axium/kino');
	mkdirSync(data_dir, { recursive: true });
	mkdirSync(images.cache.directory, { recursive: true });
	await downloads.update();
	await subtitles.saveMissing();
}

export async function configChanged() {
	await downloads.update();
}

export async function statusText(): Promise<string> {
	const { kino_movie_uploads: movies, kino_tv_uploads: episodes } = await count('kino_movie_uploads', 'kino_tv_uploads');

	return `${movies} movies and ${episodes} episodes`;
}
