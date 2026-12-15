import { prefix, token } from '@axium/client/requests';
import { text } from '@james-pre/locales';
import { File, Http, ImageSource, knownFolders, path, type HttpResponse } from '@nativescript/core';

export interface Photo {
	data: Uint8Array;
	type: string;
}

function pictureURL(userId: string): string {
	return new URL(`/raw/pfp/${userId}`, prefix).href;
}

function authorization(): Record<string, string> {
	return token ? { Authorization: 'Bearer ' + token } : {};
}

function cachePath(userId: string): string {
	return path.join(knownFolders.documents().getFolder('pictures').path, userId);
}

/** A user's picture as it was last downloaded, so it shows offline */
export function cachedPicture(userId: string): ImageSource | null {
	const file = cachePath(userId);
	return File.exists(file) ? ImageSource.fromFileSync(file) : null;
}

/**
 * Downloads a user's picture and caches it.
 * Resolves with `null` when the user has no picture, or `undefined` when it could not be downloaded, such as offline.
 */
export async function downloadPicture(userId: string): Promise<ImageSource | null | undefined> {
	let response: HttpResponse;
	try {
		response = await Http.request({ url: pictureURL(userId), method: 'GET', headers: authorization() });
	} catch {
		return undefined;
	}

	const file = cachePath(userId);

	if (response.statusCode == 404) {
		if (File.exists(file)) File.fromPath(file).removeSync();
		return null;
	}

	if (response.statusCode >= 400 || !response.content) return undefined;

	response.content.toFile(file);
	return await response.content.toImage();
}

async function send(method: 'POST' | 'DELETE', userId: string, photo?: Photo): Promise<void> {
	const response = await Http.request({
		url: pictureURL(userId),
		method,
		headers: {
			...authorization(),
			...(photo && { 'Content-Type': photo.type, 'Content-Length': photo.data.byteLength.toString() }),
		},
		content: photo?.data,
	});

	if (response.statusCode < 400) return;

	let message: string | undefined;
	try {
		message = response.content?.toJSON().message;
	} catch {}
	throw new Error(message ?? text('mobile.account.picture_failed'));
}

export async function uploadPicture(userId: string, photo: Photo): Promise<void> {
	await send('POST', userId, photo);
}

export async function removePicture(userId: string): Promise<void> {
	await send('DELETE', userId);
}
