import { getConfig } from '@axium/core';
import type { Schema } from '@axium/server/database';
import * as jobs from '@axium/server/jobs';
import * as io from 'ioium/node';
import * as kt from 'kinotool';
import type { Transaction } from 'kysely';
import { spawn } from 'node:child_process';
import { existsSync, renameSync, rmSync } from 'node:fs';
import * as z from 'zod';
import { KinoMediaTarget, type KinoFailedRemux } from '../common.js';
import { mediaPath } from './media.js';

function keyOf(target: KinoMediaTarget): string {
	return target.type == 'movie' ? `movie/${target.id}` : `tv/${target.id}/${target.season}/${target.episode}`;
}

const remuxes = jobs.define('kino.remux', {
	input: z.object({ target: KinoMediaTarget }),
	concurrency: 2,
	// A server that crashes partway through uses up an attempt
	attempts: 5,
	backoff: { seconds: 5 },
	async run({ target }, { signal }) {
		if (getConfig('@axium/kino').remux == 'original') return;

		const base = mediaPath(target);
		const input = base + '.mkv',
			output = base + '.mp4';

		// Nothing to do for files that were uploaded as MP4 or have already been remuxed
		if (!existsSync(input) || existsSync(output)) return;

		io.info('Kino: remuxing', input);

		const { args, temp } = kt.remux.plan(input, output);
		const ffmpeg = spawn('ffmpeg', args, { stdio: 'ignore', signal, killSignal: 'SIGKILL' });
		const closed = Promise.withResolvers<number | null>();
		ffmpeg.on('error', error => {
			// Without a process there is nothing to wait for
			if (!ffmpeg.pid) closed.reject(error);
		});
		ffmpeg.on('close', closed.resolve);

		try {
			const code = await closed.promise;
			signal.throwIfAborted();
			if (code !== 0) throw new Error(`ffmpeg failed with code ${code}`);
			renameSync(temp, output);
		} finally {
			rmSync(temp, { force: true });
		}

		io.info('Kino: remuxed', input);

		/**
		 * Deleting the original is safe while it is being read: the inode survives until every
		 * open handle is closed, and new requests resolve to the MP4.
		 */
		if (getConfig('@axium/kino').remux == 'replace') rmSync(input, { force: true });
	},
	failed({ target }, error) {
		io.warn(`Kino: could not remux ${mediaPath(target)}.mkv:`, io.errorText(error));
	},
});

/**
 * Queue remuxing a freshly added MKV to MP4, if the config asks for it.
 * Until it finishes, `resolveMedia` keeps serving the MKV.
 */
export async function start(target: KinoMediaTarget, transaction?: Transaction<Schema>): Promise<void> {
	if (getConfig('@axium/kino').remux == 'original') return;
	await remuxes.enqueue({ target }, { key: keyOf(target), transaction });
}

/** Stop remuxing something that is being removed */
export async function cancel(target: KinoMediaTarget): Promise<void> {
	await remuxes.cancel(keyOf(target));
}

export async function listFailed(): Promise<KinoFailedRemux[]> {
	const failed = await remuxes.list({ state: 'failed' });
	return failed.map(({ input, lastError }) => ({ target: input.target, error: lastError }));
}

/** @returns whether there was a failed remux to try again */
export async function retry(target: KinoMediaTarget): Promise<boolean> {
	return !!(await remuxes.retry(keyOf(target)));
}
