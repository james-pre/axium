import type { IconName } from '@axium/client/icons';
import { ImageSource, Screen, Utils } from '@nativescript/core';

/** The contents of `@axium/client`'s Font Awesome sprites, by style */
const sprites = new Map<string, string>();

function sprite(style: string): string {
	const cached = sprites.get(style);
	if (cached) return cached;

	const stream = new java.io.DataInputStream(
		Utils.android
			.getApplicationContext()
			.getAssets()
			.open(style + '.svg')
	);
	const bytes = Array.create('byte', stream.available());
	stream.readFully(bytes);
	stream.close();

	const content = new java.lang.String(bytes, 'UTF-8').toString();
	sprites.set(style, content);
	return content;
}

function draw(icon: IconName, size: number): ImageSource {
	const [style, name] = icon.includes('/') ? icon.split('/') : ['solid', icon];
	const content = sprite(style);
	const start = content.indexOf(`<symbol id="${name}"`);
	const symbol = start == -1 ? '' : content.slice(start, content.indexOf('</symbol>', start));
	const [, , width, height] = (/viewBox="([^"]+)"/.exec(symbol)?.[1] ?? '0 0 1 1').split(' ').map(Number);

	const pixels = Math.ceil(size * Screen.mainScreen.scale);
	const bitmap = android.graphics.Bitmap.createBitmap(pixels, pixels, android.graphics.Bitmap.Config.ARGB_8888);
	const canvas = new android.graphics.Canvas(bitmap);
	const scale = pixels / Math.max(width, height);
	canvas.translate((pixels - width * scale) / 2, (pixels - height * scale) / 2);
	canvas.scale(scale, scale);

	const paint = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
	paint.setColor(android.graphics.Color.WHITE);
	for (const [, data] of symbol.matchAll(/<path[^>]*\sd="([^"]+)"/g)) {
		canvas.drawPath(androidx.core.graphics.PathParser.createPathFromPathData(data), paint);
	}

	return new ImageSource(bitmap);
}

const images = new Map<string, ImageSource>();

/** Draws `icon` in white, `size` device-independent pixels square, for coloring with `tint-color`. */
export function iconImage(icon: IconName, size: number): ImageSource {
	const key = icon + '@' + size;
	const image = images.get(key) ?? draw(icon, size);
	images.set(key, image);
	return image;
}
