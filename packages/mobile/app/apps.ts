import { Utils } from '@nativescript/core';

export interface InstalledApp {
	package: string;
	label: string;
}

/** Axium apps installed on this device that share the Axium app's signing key. */
export function installedApps(): InstalledApp[] {
	const context = Utils.android.getApplicationContext();
	const packages = context.getPackageManager();
	const launcher = new android.content.Intent(android.content.Intent.ACTION_MAIN).addCategory(android.content.Intent.CATEGORY_LAUNCHER);
	const activities = packages.queryIntentActivities(launcher, 0);
	const apps: InstalledApp[] = [];

	for (let i = 0; i < activities.size(); i++) {
		const info = activities.get(i).activityInfo;
		if (!info.packageName.startsWith(context.getPackageName() + '.')) continue;
		if (packages.checkSignatures(context.getPackageName(), info.packageName) != android.content.pm.PackageManager.SIGNATURE_MATCH)
			continue;
		apps.push({ package: info.packageName, label: info.loadLabel(packages).toString() });
	}

	return apps.sort((a, b) => a.label.localeCompare(b.label));
}

export function openApp(app: InstalledApp): void {
	const context = Utils.android.getApplicationContext();
	const intent = context.getPackageManager().getLaunchIntentForPackage(app.package);
	if (!intent) return;
	intent.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
	context.startActivity(intent);
}

export function isDebugBuild(): boolean {
	const flags = Utils.android.getApplicationContext().getApplicationInfo().flags;
	return (flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0;
}
