import { prefix, token } from '@axium/client/requests';
import { File, Http, ImageSource, knownFolders, path, type HttpResponse } from '@nativescript/core';

export function pictureURL(userId: string): string {
	return new URL(`/raw/pfp/${userId}`, prefix).href;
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
		response = await Http.request({
			url: pictureURL(userId),
			method: 'GET',
			headers: token ? { Authorization: 'Bearer ' + token } : {},
		});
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
