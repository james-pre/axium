import { saveResponses } from '@axium/client/requests';
import { ApplicationSettings, knownFolders, path, type File } from '@nativescript/core';
import type { AccountInfo } from './account';
import { readJSON, writeJSON } from './files';
import { fileNameFor } from './native';

const ownerKey = 'responses.owner';

/** How many responses are kept */
const maxResponses = 2000;

/**
 * Keeps an account's API responses on the device, so they are available offline.
 * Responses saved for another account are discarded.
 * @param isSaved Whether responses from an endpoint are kept
 */
export function saveAccountResponses(account: AccountInfo, isSaved: (endpoint: string) => boolean): void {
	const folder = knownFolders.documents().getFolder('responses');
	const owner = `${account.userId}@${account.server}`;

	if (ApplicationSettings.getString(ownerKey) != owner) {
		folder.clearSync();
		ApplicationSettings.setString(ownerKey, owner);
	}

	const files = folder.getEntitiesSync() as File[];
	const excess = files.length - maxResponses;
	if (excess > 0) for (const file of files.sort((a, b) => +a.lastModified - +b.lastModified).slice(0, excess)) file.removeSync();

	const pathOf = (key: string) => path.join(folder.path, fileNameFor(key) + '.json');

	const storage = {
		read(key: string): unknown {
			try {
				return readJSON(pathOf(key));
			} catch (error) {
				console.warn('Ignoring invalid saved response:', error);
				return null;
			}
		},
		write(key: string, response: unknown): void {
			try {
				writeJSON(pathOf(key), response);
			} catch (error) {
				console.error('Could not save a response:', error);
			}
		},
	};
	saveResponses(storage, isSaved);
}
