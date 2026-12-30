import { text } from '@james-pre/locales';
import { Utils } from '@nativescript/core';
import { activityResult } from './intents';
import type { Photo } from './pictures';

export function copyBytes(bytes: androidNative.Array<number>): Uint8Array<ArrayBuffer> {
	const buffer = java.nio.ByteBuffer.allocateDirect(bytes.length);
	buffer.put(bytes);
	return new Uint8Array(ArrayBuffer.from(buffer));
}

/** Reads a picture shared by another app. */
export function readPhoto(uri: android.net.Uri): Photo {
	const resolver = Utils.android.getApplicationContext().getContentResolver();
	const stream = resolver.openInputStream(uri);
	if (!stream) throw new Error(text('mobile.photo.unreadable'));

	try {
		const output = new java.io.ByteArrayOutputStream();
		const chunk = Array.create('byte', 64 * 1024);
		for (let count = stream.read(chunk); count != -1; count = stream.read(chunk)) output.write(chunk, 0, count);

		return { data: copyBytes(output.toByteArray()), type: resolver.getType(uri) ?? 'image/jpeg' };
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
	const uri = (await activityResult(pickerIntent()))?.getData();
	return uri ? readPhoto(uri) : null;
}
