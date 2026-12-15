import { AndroidApplication, Application, Utils, type AndroidActivityResultEventData } from '@nativescript/core';
import { text } from '@james-pre/locales';

export interface Photo {
	data: Uint8Array;
	type: string;
}

const requestCode = 0x0a41;

function read(uri: android.net.Uri): Photo {
	const resolver = Utils.android.getApplicationContext().getContentResolver();
	const stream = resolver.openInputStream(uri);
	if (!stream) throw new Error(text('mobile.photo.unreadable'));

	try {
		const output = new java.io.ByteArrayOutputStream();
		const chunk = Array.create('byte', 64 * 1024);
		for (let count = stream.read(chunk); count != -1; count = stream.read(chunk)) output.write(chunk, 0, count);

		const bytes = output.toByteArray();
		const buffer = java.nio.ByteBuffer.allocateDirect(bytes.length);
		buffer.put(bytes);

		return { data: new Uint8Array(ArrayBuffer.from(buffer)), type: resolver.getType(uri) ?? 'image/jpeg' };
	} finally {
		stream.close();
	}
}

function pickerIntent(): android.content.Intent {
	if (android.os.Build.VERSION.SDK_INT >= 33) return new android.content.Intent(android.provider.MediaStore.ACTION_PICK_IMAGES);
	return new android.content.Intent(android.content.Intent.ACTION_GET_CONTENT).setType('image/*');
}

/** Lets the user pick a photo with the system photo picker, resolving with `null` if they back out. */
export async function pickPhoto(): Promise<Photo | null> {
	const activity = Utils.android.getCurrentActivity();
	if (!activity) throw new Error(text('mobile.not_foreground'));

	const { promise, resolve, reject } = Promise.withResolvers<Photo | null>();

	function onResult(event: AndroidActivityResultEventData): void {
		if (event.requestCode != requestCode) return;
		Application.android.off(AndroidApplication.activityResultEvent, onResult);

		const uri = event.resultCode == android.app.Activity.RESULT_OK ? event.intent?.getData() : null;
		if (!uri) return resolve(null);

		try {
			resolve(read(uri));
		} catch (error) {
			reject(error);
		}
	}

	Application.android.on(AndroidApplication.activityResultEvent, onResult);
	activity.startActivityForResult(pickerIntent(), requestCode);

	return await promise;
}
