import { obtainiumLink, type MobileApp } from '@axium/mobile/obtainium';
import { Utils } from '@nativescript/core';
import apps from '../apps.json' with { type: 'json' };

export interface AppStatus extends MobileApp {
	/** The installed version, when the app is installed with the Axium app's signing key */
	version?: string;
}

/** The plugins' apps, and which of them are installed */
export function pluginApps(): AppStatus[] {
	const context = Utils.android.getApplicationContext();
	const packages = context.getPackageManager();
	const own = context.getPackageName();

	return apps.map(app => {
		if (packages.checkSignatures(own, app.package) != android.content.pm.PackageManager.SIGNATURE_MATCH) return app;
		return { ...app, version: packages.getPackageInfo(app.package, 0).versionName };
	});
}

export function openApp(app: MobileApp): void {
	const context = Utils.android.getApplicationContext();
	const intent = context.getPackageManager().getLaunchIntentForPackage(app.package);
	if (!intent) return;
	intent.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
	context.startActivity(intent);
}

function viewIntent(link: string): android.content.Intent {
	return new android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse(link)).addFlags(
		android.content.Intent.FLAG_ACTIVITY_NEW_TASK
	);
}

export function hasObtainium(): boolean {
	const packages = Utils.android.getApplicationContext().getPackageManager();
	return !!viewIntent('obtainium://app/').resolveActivity(packages);
}

/** Opens Obtainium's import screen for the app. */
export function addToObtainium(app: MobileApp): void {
	Utils.android.getApplicationContext().startActivity(viewIntent(obtainiumLink(app)));
}

export function isDebugBuild(): boolean {
	const flags = Utils.android.getApplicationContext().getApplicationInfo().flags;
	return (flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0;
}
