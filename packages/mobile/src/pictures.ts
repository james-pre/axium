import { NetworkError, prefix, token } from '@axium/client/requests';
import { text } from '@james-pre/locales';
import { File, Http, ImageSource, knownFolders, path, type HttpResponse } from '@nativescript/core';

export interface Photo {
	data: Uint8Array;
	type: string;
}

/** The route of a user's picture, for the functions below */
export function userPicture(userId: string): string {
	return '/raw/pfp/' + userId;
}

function authorization(): Record<string, string> {
	return token ? { Authorization: 'Bearer ' + token } : {};
}

/** Where a picture is cached, whether or not it has been downloaded */
export function picturePath(route: string): string {
	return path.join(knownFolders.documents().getFolder('pictures').path, route.slice(route.lastIndexOf('/') + 1));
}

/** Whether the cached picture is the one from `changed` */
export function isPictureCurrent(route: string, changed: Date): boolean {
	return new java.io.File(picturePath(route)).lastModified() == changed.getTime();
}

/** A picture as it was last downloaded, so it shows offline */
export function cachedPicture(route: string): ImageSource | null {
	const file = picturePath(route);
	return File.exists(file) ? ImageSource.fromFileSync(file) : null;
}

/** Saves a photo's data to a file. */
export function writePhoto(filePath: string, { data }: Photo): void {
	const output = new java.io.FileOutputStream(filePath);
	try {
		// Writing moves the position of the buffer behind the data
		output.getChannel().write(data.slice() as unknown as java.nio.ByteBuffer);
	} finally {
		output.close();
	}
}

/** Shows `photo` as a picture until it is downloaded from the server. */
export function cachePicture(route: string, photo: Photo, changed: Date): void {
	const file = picturePath(route);
	writePhoto(file, photo);
	new java.io.File(file).setLastModified(changed.getTime());
}

/**
 * Downloads a picture and caches it.
 * Resolves with `null` when there is no picture, or `undefined` when it could not be downloaded, such as offline.
 * @param changed When the picture last changed, for `isPictureCurrent`
 */
export async function downloadPicture(route: string, changed?: Date): Promise<ImageSource | null | undefined> {
	let response: HttpResponse;
	try {
		response = await Http.request({ url: new URL(route, prefix).href, method: 'GET', headers: authorization() });
	} catch {
		return undefined;
	}

	const file = picturePath(route);

	if (response.statusCode == 404) {
		if (File.exists(file)) File.fromPath(file).removeSync();
		return null;
	}

	if (response.statusCode >= 400 || !response.content) return undefined;

	response.content.toFile(file);
	if (changed) new java.io.File(file).setLastModified(changed.getTime());
	return await response.content.toImage();
}

async function send(method: 'POST' | 'DELETE', route: string, photo?: Photo): Promise<void> {
	const response = await Http.request({
		url: new URL(route, prefix).href,
		method,
		headers: {
			...authorization(),
			...(photo && { 'Content-Type': photo.type, 'Content-Length': photo.data.byteLength.toString() }),
		},
		content: photo?.data,
	}).catch(error => {
		throw new NetworkError(String(error?.message ?? error), { cause: error });
	});

	if (response.statusCode < 400) return;

	let message: string | undefined;
	try {
		message = response.content?.toJSON().message;
	} catch {}
	throw Object.assign(new Error(message ?? text('mobile.photo.update_failed')), { status: response.statusCode });
}

export async function uploadPicture(route: string, photo: Photo): Promise<void> {
	await send('POST', route, photo);
}

export async function removePicture(route: string): Promise<void> {
	await send('DELETE', route);
}
