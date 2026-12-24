import { errorText } from 'ioium';

/** Large files the user chose to keep in this browser, for opening them offline */

const storeName = 'files';

/** How much is written at once, which is lost when saving stops in between, in bytes */
const partSize = 32 * 1024 * 1024;

/** The most a single response contains, in bytes */
const maxResponse = 16 * 1024 * 1024;

/** Lets only one tab save files at a time */
const lockName = 'axium-files';

export interface OfflineFileInit {
	/** The path on the server */
	path: string;
	/** The expected size in bytes, until the server says how large the file is */
	size: number;
	/** Describes the file to whoever added it */
	data: unknown;
}

export interface OfflineFile extends OfflineFileInit {
	type: string;
	/** How much of it is in this browser, in bytes */
	saved: number;
	added: Date;
	/** Why it can't be saved */
	error: string | null;
}

/** Whether a file is completely in this browser */
export function isKept({ saved, size, error }: Pick<OfflineFile, 'saved' | 'size' | 'error'>): boolean {
	return !error && size > 0 && saved >= size;
}

function result<T>(request: IDBRequest<T>): Promise<T> {
	const { promise, resolve, reject } = Promise.withResolvers<T>();
	request.onsuccess = () => resolve(request.result);
	request.onerror = () => reject(request.error!);
	return promise;
}

let opened: Promise<IDBDatabase> | undefined;

async function records(mode: IDBTransactionMode): Promise<IDBObjectStore> {
	if (!opened) {
		const request = indexedDB.open('axium-files', 1);
		request.onupgradeneeded = () => request.result.createObjectStore(storeName, { keyPath: 'path' });
		opened = result(request);
	}
	return (await opened).transaction(storeName, mode).objectStore(storeName);
}

/** The folder with the parts of a file */
async function folderOf(path: string, create: boolean): Promise<FileSystemDirectoryHandle> {
	const root = await navigator.storage.getDirectory();
	const files = await root.getDirectoryHandle(storeName, { create });
	return await files.getDirectoryHandle(encodeURIComponent(path), { create });
}

/** Responds with a file that is kept in this browser, or part of it. Results in nothing when it isn't. */
export async function offlineResponse(request: Request): Promise<Response | null> {
	const { pathname } = new URL(request.url);
	const file: OfflineFile | undefined = await result((await records('readonly')).get(pathname));
	if (!file || !isKept(file)) return null;

	const range = request.headers.get('Range')?.match(/^bytes=(\d+)-(\d*)$/);
	const start = Number(range?.[1] ?? 0);
	if (start >= file.size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${file.size}` } });
	const last = Math.min(range?.[2] ? Number(range[2]) : Infinity, file.size - 1, range ? start + maxResponse - 1 : Infinity);

	const folder = await folderOf(pathname, false);
	const pieces: Blob[] = [];
	for (let part = Math.floor(start / partSize); part * partSize <= last; part++) {
		const content = await (await folder.getFileHandle(String(part))).getFile();
		pieces.push(content.slice(Math.max(start - part * partSize, 0), last + 1 - part * partSize));
	}

	return new Response(new Blob(pieces), {
		status: range ? 206 : 200,
		headers: {
			'Accept-Ranges': 'bytes',
			'Content-Type': file.type,
			'Content-Length': String(last - start + 1),
			...(range && { 'Content-Range': `bytes ${start}-${last}/${file.size}` }),
		},
	});
}

/** Whether this browser can keep files, which only works once it can open the site offline */
export function canKeepFiles(): boolean {
	return !!navigator.serviceWorker?.controller && !!navigator.storage?.getDirectory && !!navigator.locks;
}

/** Files that can't be saved, rather than the server being unreachable */
class FileError extends Error {}

/** Keeps large files in this browser, continuing where it stopped when the page is opened again. */
class OfflineFiles {
	protected files: OfflineFile[] = [];
	protected readonly listeners = new Set<() => void>();
	/** Tells other tabs about changes */
	protected readonly channel = new BroadcastChannel('axium-files');
	/** Stops saving the current file */
	protected current?: { path: string; controller: AbortController };
	protected isSaving = false;

	/** Resolves once the files are known */
	public readonly loaded: Promise<void>;

	public constructor() {
		this.channel.onmessage = () => void this.reload();
		addEventListener('online', () => void this.save());
		this.loaded = this.reload().then(() => void this.save());
	}

	/** Every file that is kept or will be, oldest first */
	public list(): OfflineFile[] {
		return this.files;
	}

	public onChange(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	protected notify(): void {
		for (const listener of this.listeners) listener();
	}

	protected async reload(): Promise<void> {
		const files: OfflineFile[] = await result((await records('readonly')).getAll());
		this.files = files.sort((a, b) => a.added.getTime() - b.added.getTime());
		this.notify();
	}

	protected async changed(): Promise<void> {
		this.channel.postMessage(null);
		await this.reload();
	}

	public async add(...inits: OfflineFileInit[]): Promise<void> {
		void navigator.storage.persist();
		const now = Date.now();
		for (const [index, init] of inits.entries()) {
			const existing = this.files.find(({ path }) => path == init.path);
			if (existing && !existing.error) continue;
			const added = new Date(now + index);
			await result((await records('readwrite')).put({ type: '', saved: 0, added, ...existing, ...init, error: null }));
		}
		await this.changed();
		void this.save();
	}

	public async remove(...paths: string[]): Promise<void> {
		for (const path of paths) {
			await result((await records('readwrite')).delete(path));
			if (this.current?.path == path) this.current.controller.abort();
			const root = await navigator.storage.getDirectory();
			const files = await root.getDirectoryHandle(storeName, { create: true });
			await files.removeEntry(encodeURIComponent(path), { recursive: true }).catch(() => {});
		}
		await this.changed();
	}

	/** Saves files one after another, until all of them are here or the server can't be reached. */
	protected async save(): Promise<void> {
		if (this.isSaving) return;
		this.isSaving = true;
		try {
			await navigator.locks.request(lockName, async () => {
				for (;;) {
					await this.reload();
					const file = this.files.find(file => !file.error && !isKept(file));
					if (!file) break;
					await this.saveFile(file);
				}
			});
		} catch (error) {
			console.debug('Could not save files for offline use:', errorText(error));
		} finally {
			this.isSaving = false;
		}
	}

	protected async update(path: string, changes: Partial<OfflineFile>): Promise<void> {
		const store = await records('readwrite');
		const existing: OfflineFile | undefined = await result(store.get(path));
		if (existing) await result(store.put({ ...existing, ...changes }));
		await this.changed();
	}

	/** @throws when the server can't be reached */
	protected async saveFile(file: OfflineFile): Promise<void> {
		const controller = new AbortController();
		this.current = { path: file.path, controller };
		try {
			await this.fetchFile(file, controller.signal);
		} catch (error) {
			if (controller.signal.aborted) return;
			const isFull = error instanceof DOMException && error.name == 'QuotaExceededError';
			if (!isFull && !(error instanceof FileError)) throw error;
			await this.update(file.path, { error: errorText(error) });
		} finally {
			this.current = undefined;
		}
	}

	protected async fetchFile({ path, saved }: OfflineFile, signal: AbortSignal): Promise<void> {
		const response = await fetch(path, { headers: { Range: `bytes=${saved}-` }, signal });
		const { status, headers } = response;
		if (status > 500) throw new Error('The server is unreachable: ' + status);
		if (status != 206 || !response.body) {
			const { message } = await response.json().catch(() => ({ message: undefined }));
			throw new FileError(message ?? 'The server responded with status ' + status);
		}

		const size = Number(headers.get('Content-Range')?.split('/')[1]);
		await this.update(path, { size, type: headers.get('Content-Type') ?? 'application/octet-stream' });

		const folder = await folderOf(path, true);
		const reader = response.body.getReader();
		let part: FileSystemWritableFileStream | undefined,
			written = 0;

		const finishPart = async () => {
			await part?.close();
			part = undefined;
			saved += written;
			written = 0;
			await this.update(path, { saved });
		};

		try {
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				for (let chunk = value; chunk.length;) {
					part ??= await (await folder.getFileHandle(String(saved / partSize), { create: true })).createWritable();
					const piece = chunk.subarray(0, partSize - written);
					await part.write(piece);
					written += piece.length;
					chunk = chunk.subarray(piece.length);
					if (written == partSize) await finishPart();
				}
			}
			if (written) await finishPart();
		} catch (error) {
			await part?.abort().catch(() => {});
			throw error;
		}
	}
}

let instance: OfflineFiles | undefined;

export type { OfflineFiles };

/** The files kept in this browser */
export function offlineFiles(): OfflineFiles {
	return (instance ??= new OfflineFiles());
}

export async function forgetOfflineFiles(): Promise<void> {
	if (!navigator.storage?.getDirectory) return;
	await result((await records('readwrite')).clear());
	const root = await navigator.storage.getDirectory();
	await root.removeEntry(storeName, { recursive: true }).catch(() => {});
}
