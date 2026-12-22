import { Switch, colorProperty, type Color } from '@nativescript/core';

/** NativeScript doesn't convert arrays of numbers to `int[]`. */
function intArray(...values: number[]): number[] {
	const array = Array.create('int', values.length);
	for (let i = 0; i < values.length; i++) array[i] = values[i];
	return array;
}

/** Creates colors for a switch's checked and unchecked states. */
function stateColors(checked: Color, unchecked: Color): android.content.res.ColorStateList {
	const states = Array.create('[I', 2);
	states[0] = intArray(android.R.attr.state_checked);
	states[1] = intArray();
	return new android.content.res.ColorStateList(states, intArray(checked.android, unchecked.android));
}

/**
 * A Material 3 switch.
 * `color` is for the thumb and outline when off, `background-color` the track when on, and `off-background-color` the track when off and the thumb when on.
 */
// @ts-expect-error 2415 `setNativeBackgroundColor` is private in NativeScript's typings
export class MaterialSwitch extends Switch {
	declare nativeViewProtected: any;

	createNativeView(): any {
		return new com.google.android.material.materialswitch.MaterialSwitch(this._context);
	}

	/** NativeScript calls this when either background color or `checked` changes. */
	setNativeBackgroundColor(): void {
		this.updateColors();
	}

	[colorProperty.setNative](): void {
		this.updateColors();
	}

	private updateColors(): void {
		const view: com.google.android.material.materialswitch.MaterialSwitch | null = this.nativeViewProtected;
		const { color, backgroundColor, offBackgroundColor } = this;
		if (!view || !color || !backgroundColor || !offBackgroundColor) return;

		view.setThumbTintList(stateColors(offBackgroundColor, color));
		view.setTrackTintList(stateColors(backgroundColor as Color, offBackgroundColor));
		view.setTrackDecorationTintList(stateColors(backgroundColor as Color, color));
	}
}
