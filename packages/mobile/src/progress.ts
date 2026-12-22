import { backgroundInternalProperty, colorProperty, Utils, View, type Color } from '@nativescript/core';
import { intArray } from './native';

type Indicator = com.google.android.material.progressindicator.BaseProgressIndicator;

const steps = 1000;

/** A Material progress indicator. `color` is for the progress, and `background-color` for the track. */
abstract class ProgressIndicator extends View {
	declare nativeViewProtected: Indicator;

	private _value: number | null = null;

	/** From 0 to 1, or `null` to show activity instead */
	get value(): number | null {
		return this._value;
	}

	set value(value: number | null) {
		this._value = value;
		if (this.nativeViewProtected) this.showValue(true);
	}

	initNativeView(): void {
		super.initNativeView();
		this.nativeViewProtected.setMax(steps);
		this.nativeViewProtected.setIndicatorTrackGapSize(0);
		this.showValue(false);
	}

	private showValue(animated: boolean): void {
		if (this._value === null) this.nativeViewProtected.setIndeterminate(true);
		else this.nativeViewProtected.setProgressCompat(Math.round(this._value * steps), animated);
	}

	[colorProperty.setNative](): void {
		if (this.color) this.nativeViewProtected.setIndicatorColor(intArray(this.color.android));
	}

	[backgroundInternalProperty.setNative](): void {
		const color = this.backgroundColor as Color | null;
		if (color) this.nativeViewProtected.setTrackColor(color.android);
	}
}

export class LinearProgress extends ProgressIndicator {
	createNativeView(): Indicator {
		const view = new com.google.android.material.progressindicator.LinearProgressIndicator(this._context);
		const thickness = Utils.layout.toDevicePixels(4);
		view.setTrackThickness(thickness);
		view.setTrackCornerRadius(thickness / 2);
		view.setTrackStopIndicatorSize(0);
		return view;
	}
}

export class CircularProgress extends ProgressIndicator {
	private _size = 20;

	/** The diameter, in device-independent pixels */
	get size(): number {
		return this._size;
	}

	set size(size: number) {
		this._size = size;
		if (this.nativeViewProtected) this.showSize();
	}

	createNativeView(): Indicator {
		return new com.google.android.material.progressindicator.CircularProgressIndicator(this._context);
	}

	initNativeView(): void {
		super.initNativeView();
		this.showSize();
	}

	private showSize(): void {
		const view = this.nativeViewProtected as com.google.android.material.progressindicator.CircularProgressIndicator;
		const size = Utils.layout.toDevicePixels(this._size);
		view.setIndicatorInset(0);
		view.setIndicatorSize(size);
		view.setTrackThickness(Math.round(size * 0.15));
	}
}
