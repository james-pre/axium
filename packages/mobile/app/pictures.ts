import { token } from '@axium/client/requests';
import { pictureURL } from '@axium/mobile/pictures';
import { text } from '@james-pre/locales';
import { Http } from '@nativescript/core';
import type { Photo } from './photo';

async function send(method: 'POST' | 'DELETE', userId: string, photo?: Photo): Promise<void> {
	const response = await Http.request({
		url: pictureURL(userId),
		method,
		headers: {
			Authorization: 'Bearer ' + token,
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
