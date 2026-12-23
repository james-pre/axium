import { upload } from 'utilium/dom';
import { origin } from '../requests.js';

/** Lets the user pick an image, then sends it to a path such as `/raw/pfp/:id`. */
export async function uploadImage(path: string): Promise<void> {
	const image = await upload('image/*');
	const response = await fetch(origin + path, {
		method: 'POST',
		headers: { 'content-type': image.type, 'content-length': image.size.toString() },
		body: image,
	});
	if (response.ok) return;

	const { message } = await response.json().catch(() => ({ message: response.statusText }));
	throw new Error(message);
}
