import { forMime } from '@axium/core/icons';
import mimeIcons from '@axium/mobile/icons/mime';
import { ImageSource, Screen } from '@nativescript/core';

/** A Font Awesome icon, from an `@axium/mobile/icons/<style>/<name>` import */
export interface IconData {
	width: number;
	height: number;
	/** SVG path data */
	paths: string[];
}

const images = new WeakMap<IconData, Map<number, ImageSource>>();

/** Draws `icon` in white, `size` device-independent pixels square, for coloring with `tint-color`. */
export function iconImage(icon: IconData, size: number): ImageSource {
	const sizes = images.get(icon) ?? new Map<number, ImageSource>();
	images.set(icon, sizes);

	const cached = sizes.get(size);
	if (cached) return cached;

	const pixels = Math.ceil(size * Screen.mainScreen.scale);
	const bitmap = android.graphics.Bitmap.createBitmap(pixels, pixels, android.graphics.Bitmap.Config.ARGB_8888);
	const canvas = new android.graphics.Canvas(bitmap);
	const scale = pixels / Math.max(icon.width, icon.height);
	canvas.translate((pixels - icon.width * scale) / 2, (pixels - icon.height * scale) / 2);
	canvas.scale(scale, scale);

	const paint = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
	paint.setColor(android.graphics.Color.WHITE);
	for (const data of icon.paths) canvas.drawPath(androidx.core.graphics.PathParser.createPathFromPathData(data), paint);

	const image = new ImageSource(bitmap);
	sizes.set(size, image);
	return image;
}

/** The icon for a file of `type`, the same as on the web */
export function iconForMime(type: string): IconData {
	return mimeIcons[forMime(type)] ?? mimeIcons.file;
}
