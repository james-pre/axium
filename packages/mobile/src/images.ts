import { File, Http, knownFolders, path } from '@nativescript/core';
import { fileNameFor } from './native';

function pathOf(url: string): string {
	return path.join(knownFolders.temp().getFolder('images').path, fileNameFor(url));
}

/** The path of an image that was saved before */
export function savedImage(url: string): string | null {
	const filePath = pathOf(url);
	return File.exists(filePath) ? filePath : null;
}

const saving = new Map<string, Promise<string>>();

async function download(url: string): Promise<string> {
	const response = await Http.request({ url, method: 'GET' });
	if (response.statusCode != 200 || !response.content) throw new Error(`Could not get an image: status ${response.statusCode}`);
	const filePath = pathOf(url);
	response.content.toFile(filePath);
	return filePath;
}

/** Saves a public image in the app's cache unless it already is, resolving with its path. */
export function saveImage(url: string): Promise<string> {
	const saved = savedImage(url);
	if (saved) return Promise.resolve(saved);

	const existing = saving.get(url);
	if (existing) return existing;

	const promise = download(url).finally(() => saving.delete(url));
	saving.set(url, promise);
	return promise;
}
