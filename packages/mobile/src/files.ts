import { token } from '@axium/client/requests';
import { text } from '@james-pre/locales';
import { File, Http, knownFolders, path, Utils } from '@nativescript/core';
import { activityResult } from './intents';

/** A file the user picked from the device */
export interface PickedFile {
	name: string;
	/** In bytes */
	size: number;
	type: string;
	stream(): ReadableStream<Uint8Array<ArrayBuffer>>;
}

function resolver(): android.content.ContentResolver {
	return Utils.android.getApplicationContext().getContentResolver();
}

function readable(uri: android.net.Uri): ReadableStream<Uint8Array<ArrayBuffer>> {
	const input = resolver().openInputStream(uri);
	if (!input) throw new Error(text('mobile.files.unreadable'));
	const channel = java.nio.channels.Channels.newChannel(input);
	const buffer = java.nio.ByteBuffer.allocateDirect(256 * 1024);

	return new ReadableStream({
		pull(controller) {
			buffer.clear();
			const count = channel.read(buffer);
			if (count < 0) {
				channel.close();
				controller.close();
				return;
			}
			controller.enqueue(new Uint8Array(ArrayBuffer.from(buffer), 0, count).slice());
		},
		cancel() {
			channel.close();
		},
	});
}

function pickedFile(uri: android.net.Uri): PickedFile {
	const { DISPLAY_NAME, SIZE } = android.provider.OpenableColumns;
	const cursor = resolver().query(uri, [DISPLAY_NAME, SIZE], null, null, null);
	if (!cursor?.moveToFirst()) throw new Error(text('mobile.files.unreadable'));

	try {
		return {
			name: cursor.getString(0),
			size: cursor.getLong(1),
			type: resolver().getType(uri) ?? 'application/octet-stream',
			stream: () => readable(uri),
		};
	} finally {
		cursor.close();
	}
}

/** Lets the user pick files with the system file picker, resolving with none if they back out. */
export async function pickFiles(): Promise<PickedFile[]> {
	const { Intent } = android.content;
	const picker = new Intent(Intent.ACTION_OPEN_DOCUMENT)
		.addCategory(Intent.CATEGORY_OPENABLE)
		.setType('*/*')
		.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);

	const result = await activityResult(picker);
	const clips = result?.getClipData();
	if (!clips) {
		const uri = result?.getData();
		return uri ? [pickedFile(uri)] : [];
	}

	return Array.from({ length: clips.getItemCount() }, (_, i) => pickedFile(clips.getItemAt(i).getUri()));
}

/** Where a file in the app's cache goes, for passing it to other apps */
function cachePath(name: string): string {
	return path.join(knownFolders.temp().getFolder('downloads').path, name.replaceAll('/', '_'));
}

/** Writes text to a file in the app's cache, returning its path. */
export function writeCacheFile(name: string, content: string): string {
	const filePath = cachePath(name);
	File.fromPath(filePath).writeTextSync(content, error => {
		throw error;
	});
	return filePath;
}

/** Downloads `url` with the account's session into the app's cache, resolving with the file's path. */
export async function downloadFile(url: URL, name: string): Promise<string> {
	const response = await Http.request({
		url: url.href,
		method: 'GET',
		headers: token ? { Authorization: 'Bearer ' + token } : {},
	});
	if (response.statusCode >= 400) throw new Error(text('mobile.files.download_failed'));

	const filePath = cachePath(name);
	response.content!.toFile(filePath);
	return filePath;
}

function downloadsEntry(name: string, type: string): android.net.Uri | null {
	const { MediaColumns, Downloads } = android.provider.MediaStore;
	const values = new android.content.ContentValues();
	values.put(MediaColumns.DISPLAY_NAME, name);
	values.put(MediaColumns.MIME_TYPE, type);
	values.put(MediaColumns.RELATIVE_PATH, android.os.Environment.DIRECTORY_DOWNLOADS);
	return resolver().insert(Downloads.EXTERNAL_CONTENT_URI, values);
}

async function pickDestination(name: string, type: string): Promise<android.net.Uri | null> {
	const { Intent } = android.content;
	const picker = new Intent(Intent.ACTION_CREATE_DOCUMENT)
		.addCategory(Intent.CATEGORY_OPENABLE)
		.setType(type)
		.putExtra(Intent.EXTRA_TITLE, name);
	return (await activityResult(picker))?.getData() ?? null;
}

/**
 * Copies a downloaded file into the device's Downloads, or where the user picks on Android 9 and earlier.
 * @returns whether the file was saved
 */
export async function saveToDownloads(filePath: string, name: string, type: string): Promise<boolean> {
	const destination = android.os.Build.VERSION.SDK_INT >= 29 ? downloadsEntry(name, type) : await pickDestination(name, type);
	if (!destination) return false;

	const output = resolver().openOutputStream(destination);
	if (!output) return false;
	try {
		java.nio.file.Files.copy(new java.io.File(filePath).toPath(), output);
	} finally {
		output.close();
	}
	return true;
}

/** Where other apps can read a file in the app's cache, which needs the app to have a `FileProvider` for it */
function sharedUri(filePath: string): android.net.Uri {
	const context = Utils.android.getApplicationContext();
	return androidx.core.content.FileProvider.getUriForFile(context, context.getPackageName() + '.files', new java.io.File(filePath));
}

/** Lets the user pick another app to receive `intent`, which can read the files in it. */
function choose(intent: android.content.Intent): void {
	const { Intent } = android.content;
	intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
	Utils.android.getApplicationContext().startActivity(Intent.createChooser(intent, null!).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
}

/** Lets the user open a downloaded file in another app. */
export function openFile(filePath: string, type: string): void {
	const { Intent } = android.content;
	choose(new Intent(Intent.ACTION_VIEW).setDataAndType(sharedUri(filePath), type));
}

/** Opens the system share sheet with a file. */
export function shareFile(filePath: string, type: string): void {
	const { Intent, ClipData } = android.content;
	const uri = sharedUri(filePath);
	const intent = new Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, uri);
	intent.setClipData(ClipData.newRawUri(null!, uri));
	choose(intent);
}
