import type { PushNotification } from '@axium/core/notifications';
import { text } from '@james-pre/locales';
import { AndroidApplication, Application, ApplicationSettings, Utils } from '@nativescript/core';
import { accountInfo, currentAccount } from './account';

export const channelId = 'notifications';

/** Sent by the Axium app to a plugin's app, which shows the notification in the extra of the same name */
export const notificationAction = 'app.axium.NOTIFICATION';

const shownKey = 'notifications.shown';

/** How long to remember shown notifications, so the same one from push and a local alarm shows once */
const shownRetention = Temporal.Duration.from({ hours: 7 * 24 });

function context(): android.content.Context {
	return Utils.android.getApplicationContext();
}

export function notificationManager(): android.app.NotificationManager {
	return context().getSystemService(android.app.NotificationManager.class) as android.app.NotificationManager;
}

export function createChannel(): void {
	notificationManager().createNotificationChannel(
		new android.app.NotificationChannel(
			channelId,
			text('mobile.push.channel_notifications'),
			android.app.NotificationManager.IMPORTANCE_HIGH
		)
	);
}

/** The monochrome icon each app ships as `drawable/ic_notification` */
export function smallIcon(): number {
	return context().getResources().getIdentifier('ic_notification', 'drawable', context().getPackageName());
}

/** A stable request code, so each notification keeps its own `PendingIntent` */
export function requestCode(key: string): number {
	let hash = 0;
	for (let i = 0; i < key.length; i++) hash = (Math.imul(hash, 31) + key.charCodeAt(i)) | 0;
	return hash;
}

export function pendingActivity(key: string, intent: android.content.Intent): android.app.PendingIntent {
	return android.app.PendingIntent.getActivity(
		context(),
		requestCode(key),
		intent,
		android.app.PendingIntent.FLAG_IMMUTABLE | android.app.PendingIntent.FLAG_UPDATE_CURRENT
	);
}

/** Opens this app with a notification's URL as the intent data. */
export function launchIntent(url: string | undefined): android.content.Intent {
	const intent = context().getPackageManager().getLaunchIntentForPackage(context().getPackageName())!;
	const account = currentAccount();
	if (url && account) intent.setData(android.net.Uri.parse(new URL(url, accountInfo(account).server).href));
	return intent;
}

function identity(notification: PushNotification): string | null {
	return notification.tag && notification.timestamp ? `${notification.tag}@${notification.timestamp}` : null;
}

/** Records that a notification was shown, returning whether it already had been. */
function markShown(notification: PushNotification): boolean {
	const key = identity(notification);
	if (!key) return false;

	const shown = JSON.parse(ApplicationSettings.getString(shownKey, '{}')) as Record<string, string>;
	if (key in shown) return true;

	const now = Temporal.Now.instant();
	shown[key] = now.toString();

	const forgotten = now.subtract(shownRetention);
	for (const [other, time] of Object.entries(shown)) {
		if (Temporal.Instant.compare(Temporal.Instant.from(time), forgotten) < 0) delete shown[other];
	}
	ApplicationSettings.setString(shownKey, JSON.stringify(shown));
	return false;
}

/**
 * Shows a notification, unless one with the same tag and timestamp was already shown.
 * @param fallbackTag Tells notifications without a tag apart.
 */
export function showNotification(notification: PushNotification, fallbackTag: string, intent: android.content.Intent): void {
	if (markShown(notification)) return;

	createChannel();
	const tag = notification.tag ?? fallbackTag;

	const builder = new android.app.Notification.Builder(context(), channelId)
		.setSmallIcon(smallIcon())
		.setContentTitle(notification.title)
		.setAutoCancel(true)
		.setOnlyAlertOnce(true)
		.setContentIntent(pendingActivity(tag, intent));

	if (notification.timestamp) builder.setWhen(notification.timestamp).setShowWhen(true);

	if (notification.body) {
		builder.setContentText(notification.body);
		builder.setStyle(new android.app.Notification.BigTextStyle().bigText(notification.body));
	}

	notificationManager().notify(tag, 0, builder.build());
}

/** Asks for permission to show notifications, resolving with whether the app has it. */
export function requestNotificationPermission(activity: android.app.Activity): Promise<boolean> {
	const permission = android.Manifest.permission.POST_NOTIFICATIONS;
	if (android.os.Build.VERSION.SDK_INT < 33) return Promise.resolve(true);
	if (activity.checkSelfPermission(permission) == android.content.pm.PackageManager.PERMISSION_GRANTED) return Promise.resolve(true);

	const { promise, resolve } = Promise.withResolvers<boolean>();
	const code = 7101;

	const listener = (event: any) => {
		if (event.requestCode != code) return;
		Application.android.off(AndroidApplication.activityRequestPermissionsEvent, listener);
		resolve(event.grantResults.length > 0 && event.grantResults[0] == android.content.pm.PackageManager.PERMISSION_GRANTED);
	};
	Application.android.on(AndroidApplication.activityRequestPermissionsEvent, listener);

	activity.requestPermissions([permission], code);
	return promise;
}

/** Shows notifications the Axium app received for this app's plugin. Only apps signed like the Axium app can send them. */
@NativeClass()
@JavaProxy('app.axium.NotificationReceiver')
export class NotificationReceiver extends android.content.BroadcastReceiver {
	onReceive(_context: android.content.Context, intent: android.content.Intent): void {
		const json = intent.getStringExtra('notification');
		const id = intent.getStringExtra('id');
		if (!json || !id) return;

		try {
			const notification = JSON.parse(json) as PushNotification;
			showNotification(notification, id, launchIntent(notification.url));
		} catch (error) {
			console.error('Could not show notification:', error);
		}
	}
}
