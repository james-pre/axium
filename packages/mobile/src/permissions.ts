import { AndroidApplication, Application, Utils, type AndroidActivityRequestPermissionsEventData } from '@nativescript/core';

const { PERMISSION_GRANTED } = android.content.pm.PackageManager;

export function hasPermissions(...permissions: string[]): boolean {
	const context = Utils.android.getApplicationContext();
	return permissions.every(permission => context.checkSelfPermission(permission) == PERMISSION_GRANTED);
}

let lastRequestCode = 0x1b00;

/** Asks the user for permissions the app doesn't have yet, resolving with whether it has all of them. */
export async function requestPermissions(activity: android.app.Activity, ...permissions: string[]): Promise<boolean> {
	if (hasPermissions(...permissions)) return true;

	const requestCode = ++lastRequestCode;
	const { promise, resolve } = Promise.withResolvers<boolean>();

	function onResult(event: AndroidActivityRequestPermissionsEventData): void {
		if (event.requestCode != requestCode) return;
		Application.android.off(AndroidApplication.activityRequestPermissionsEvent, onResult);
		resolve(hasPermissions(...permissions));
	}

	Application.android.on(AndroidApplication.activityRequestPermissionsEvent, onResult);
	activity.requestPermissions(permissions, requestCode);
	return await promise;
}
