import { Device, Utils } from '@nativescript/core';

/** The name the user gave this device in its settings, such as "Bob's Pixel", or its model when there is none. */
export function deviceName(): string {
	const resolver = Utils.android.getApplicationContext().getContentResolver();
	return android.provider.Settings.Global.getString(resolver, android.provider.Settings.Global.DEVICE_NAME) || Device.model;
}
