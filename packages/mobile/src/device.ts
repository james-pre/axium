import { Device } from '@nativescript/core';

/** A name for this device, such as "Pixel 9 (Android 16)". */
export function deviceName(): string {
	return `${Device.model} (${Device.os} ${Device.osVersion})`;
}
