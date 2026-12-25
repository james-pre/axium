import { token } from '@axium/client/requests';
import { text } from '@james-pre/locales';
import { File, Http, knownFolders, path, Utils } from '@nativescript/core';
import { activityResult } from './intents';
import { stringArray } from './native';
import { requestPermissions } from './permissions';
import { toast } from './ui';

/** A file the user picked from the device */
export interface PickedFile {
	name: string;
	/** In bytes */
	size: number;
	type: string;
	stream(): ReadableStream<Uint8Array<ArrayBuffer>>;
	/** Copies the file to a path in the app's storage. */
	save(filePath: string): void;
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

function copyFile(uri: android.net.Uri, filePath: string): void {
	const input = resolver().openInputStream(uri);
	if (!input) throw new Error(text('mobile.files.unreadable'));
	try {
		const { REPLACE_EXISTING } = java.nio.file.StandardCopyOption;
		java.nio.file.Files.copy(input, new java.io.File(filePath).toPath(), [REPLACE_EXISTING]);
	} finally {
		input.close();
	}
}

/** The content of a file in the app's storage */
export function readFile(filePath: string): ReadableStream<Uint8Array<ArrayBuffer>> {
	return readable(android.net.Uri.fromFile(new java.io.File(filePath)));
}

/** The file at a URI that another app gave this one */
export function pickedFile(uri: android.net.Uri): PickedFile {
	const { DISPLAY_NAME, SIZE } = android.provider.OpenableColumns;
	const cursor = resolver().query(uri, [DISPLAY_NAME, SIZE], null, null, null);
	if (!cursor?.moveToFirst()) throw new Error(text('mobile.files.unreadable'));

	try {
		return {
			name: cursor.getString(0) ?? uri.getLastPathSegment() ?? '',
			size: cursor.getLong(1),
			type: resolver().getType(uri) ?? 'application/octet-stream',
			stream: () => readable(uri),
			save: filePath => copyFile(uri, filePath),
		};
	} finally {
		cursor.close();
	}
}

export interface PickOptions {
	/** MIME types to offer, which defaults to all of them */
	types?: string[];
	multiple?: boolean;
}

/** Lets the user pick files with the system file picker, resolving with none if they back out. */
export async function pickFiles({ types, multiple = true }: PickOptions = {}): Promise<PickedFile[]> {
	const { Intent } = android.content;
	const picker = new Intent(Intent.ACTION_OPEN_DOCUMENT)
		.addCategory(Intent.CATEGORY_OPENABLE)
		.setType('*/*')
		.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple);
	if (types) picker.putExtra(Intent.EXTRA_MIME_TYPES, stringArray(types));

	return pickedFiles(await activityResult(picker));
}

/** The files in the result of a picker */
function pickedFiles(result: android.content.Intent | null): PickedFile[] {
	const clips = result?.getClipData();
	if (!clips) {
		const uri = result?.getData();
		return uri ? [pickedFile(uri)] : [];
	}

	return Array.from({ length: clips.getItemCount() }, (_, i) => pickedFile(clips.getItemAt(i).getUri()));
}

/** Reads a file with text, which has to be UTF-8. */
export async function readText(file: PickedFile): Promise<string> {
	const decoder = new TextDecoder();
	let content = '';
	for await (const chunk of file.stream()) content += decoder.decode(chunk, { stream: true });
	return content + decoder.decode();
}

/** Lets the user pick photos with the system photo picker, resolving with none if they back out. */
export async function pickPhotos(): Promise<PickedFile[]> {
	const { Intent } = android.content;
	const { MediaStore } = android.provider;
	const picker =
		android.os.Build.VERSION.SDK_INT >= 33
			? new Intent(MediaStore.ACTION_PICK_IMAGES)
					.setType('image/*')
					.putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, MediaStore.getPickImagesMaxLimit())
			: new Intent(Intent.ACTION_GET_CONTENT).setType('image/*').putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
	return pickedFiles(await activityResult(picker));
}

/**
 * Lets the user take a photo with a camera app, resolving with nothing if they back out.
 * This needs the app to have a `FileProvider` for its cache.
 */
export async function takePhoto(): Promise<PickedFile[]> {
	const { Intent } = android.content;
	const { MediaStore } = android.provider;
	const filePath = cachePath(`photo-${Temporal.Now.instant().epochMilliseconds}.jpg`);
	const uri = sharedUri(filePath);
	const camera = new Intent(MediaStore.ACTION_IMAGE_CAPTURE)
		.putExtra(MediaStore.EXTRA_OUTPUT, uri)
		.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION);

	try {
		await activityResult(camera);
	} catch (error) {
		console.warn('Could not open a camera app:', error);
		throw new Error(text('mobile.files.camera_failed'), { cause: error });
	}
	return File.exists(filePath) && File.fromPath(filePath).size ? [pickedFile(uri)] : [];
}

function rethrow(error: unknown): never {
	throw error;
}

/** Reads a JSON file, resulting in nothing when it doesn't exist. */
export function readJSON(filePath: string): unknown {
	return File.exists(filePath) ? JSON.parse(File.fromPath(filePath).readTextSync(rethrow)) : null;
}

export function writeJSON(filePath: string, value: unknown): void {
	File.fromPath(filePath).writeTextSync(JSON.stringify(value), rethrow);
}

/** Where a file in the app's cache goes, for passing it to other apps */
function cachePath(name: string): string {
	return path.join(knownFolders.temp().getFolder('downloads').path, name.replaceAll('/', '_'));
}

/** Writes text to a file in the app's cache, returning its path. */
export function writeCacheFile(name: string, content: string): string {
	const filePath = cachePath(name);
	File.fromPath(filePath).writeTextSync(content, rethrow);
	return filePath;
}

/** Downloads `url` with the account's session, resolving with the file's path, which is in the app's cache by default. */
export async function downloadFile(url: URL, name: string, filePath: string = cachePath(name)): Promise<string> {
	const response = await Http.request({
		url: url.href,
		method: 'GET',
		headers: token ? { Authorization: 'Bearer ' + token } : {},
	});
	if (response.statusCode >= 400) throw new Error(text('mobile.files.download_failed'));

	response.content!.toFile(filePath);
	return filePath;
}

/**
 * Downloads `url` with the account's session into the device's Downloads, even while the app is closed.
 * Android shows the progress and result in a notification.
 * @returns whether the download started
 */
export async function downloadInBackground(url: URL, name: string, type: string): Promise<boolean> {
	const context = Utils.android.getApplicationContext();
	const activity = Utils.android.getCurrentActivity();

	const needsPermission = android.os.Build.VERSION.SDK_INT < 29;
	if (needsPermission && !(activity && (await requestPermissions(activity, android.Manifest.permission.WRITE_EXTERNAL_STORAGE))))
		return false;

	const { DownloadManager } = android.app;
	const request = new DownloadManager.Request(android.net.Uri.parse(url.href))
		.setTitle(name)
		.setMimeType(type)
		.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
		.setDestinationInExternalPublicDir(android.os.Environment.DIRECTORY_DOWNLOADS, name.replaceAll('/', '_'));
	if (token) request.addRequestHeader('Authorization', 'Bearer ' + token);

	(context.getSystemService(DownloadManager.class) as android.app.DownloadManager).enqueue(request);
	return true;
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

/** Copies a file into the device's Downloads, or where the user picks on Android 9 and earlier, and tells them once it is saved. */
export async function saveToDownloads(filePath: string, name: string, type: string): Promise<void> {
	const destination = android.os.Build.VERSION.SDK_INT >= 29 ? downloadsEntry(name, type) : await pickDestination(name, type);
	if (!destination) return;

	const output = resolver().openOutputStream(destination);
	if (!output) throw new Error(text('mobile.files.save_failed'));
	try {
		java.nio.file.Files.copy(new java.io.File(filePath).toPath(), output);
	} finally {
		output.close();
	}
	toast(text('mobile.files.saved'));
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
