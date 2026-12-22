import { ImageSource, Utils } from '@nativescript/core';

/** The longest side of a shown image, in pixels, since Android can't draw very large ones */
const maxImageSize = 4096;

function decodeImage(path: string): android.graphics.drawable.Drawable {
	if (android.os.Build.VERSION.SDK_INT < 28) {
		const resources = Utils.android.getApplicationContext().getResources();
		return new android.graphics.drawable.BitmapDrawable(resources, ImageSource.fromFileSync(path).android);
	}

	const { ImageDecoder } = android.graphics;
	return ImageDecoder.decodeDrawable(
		ImageDecoder.createSource(new java.io.File(path)),
		new ImageDecoder.OnHeaderDecodedListener({
			onHeaderDecoded(decoder, info) {
				const size = info.getSize();
				const longest = Math.max(size.getWidth(), size.getHeight());
				if (longest > maxImageSize) decoder.setTargetSampleSize(Math.ceil(longest / maxImageSize));
			},
		})
	);
}

/** Creates a view of an image, which plays if it is animated. */
export function imageView(context: android.content.Context, path: string): android.widget.ImageView {
	const image = decodeImage(path);
	const view = new android.widget.ImageView(context);
	view.setImageDrawable(image);
	if ('start' in image) (image as android.graphics.drawable.AnimatedImageDrawable).start();
	return view;
}
