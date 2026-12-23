import { spawn } from 'node:child_process';
import { constants, setPriority } from 'node:os';

/** Runs ffmpeg at a low priority, so it doesn't slow down everything else. */
export async function runFFmpeg(args: string[], signal?: AbortSignal): Promise<void> {
	const ffmpeg = spawn('ffmpeg', ['-nostdin', '-v', 'error', ...args], { stdio: 'ignore', signal, killSignal: 'SIGKILL' });
	if (ffmpeg.pid) setPriority(ffmpeg.pid, constants.priority.PRIORITY_LOW);

	const closed = Promise.withResolvers<number | null>();
	ffmpeg.on('error', error => {
		// Without a process there is nothing to wait for
		if (!ffmpeg.pid) closed.reject(error);
	});
	ffmpeg.on('close', closed.resolve);

	const code = await closed.promise;
	signal?.throwIfAborted();
	if (code !== 0) throw new Error(`ffmpeg failed with code ${code}`);
}
