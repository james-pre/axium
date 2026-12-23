import { text } from '@james-pre/locales';
import { Utils } from '@nativescript/core';
import { bytes } from 'utilium/format';
import { launchIntent, notificationManager, pendingActivity, smallIcon } from './notifications';

const channelId = 'transfers';

export interface Transfer {
	/** Both are in bytes */
	update(transferred: number, total: number): void;
	end(): void;
}

/**
 * Shows a transfer's progress in a notification, which keeps it going while the app is in the background.
 * Needs the app to declare `app.axium.transfer.TransferService`.
 */
export function showTransfer(title: string, cancel: () => void): Transfer {
	const context = Utils.android.getApplicationContext();

	notificationManager().createNotificationChannel(
		new android.app.NotificationChannel(channelId, text('mobile.transfers.channel'), android.app.NotificationManager.IMPORTANCE_LOW)
	);

	const { TransferService } = app.axium.transfer;
	const notification = new android.app.Notification.Builder(context, channelId)
		.setSmallIcon(smallIcon())
		.setContentTitle(title)
		.setContentIntent(pendingActivity(channelId, launchIntent(undefined)));

	try {
		TransferService.show(context, notification, text('generic.cancel'), new java.lang.Runnable({ run: cancel }));
	} catch (error) {
		// Android doesn't allow this when the app went to the background just before
		console.warn('Could not keep the transfer going in the background:', error);
	}

	return {
		update: (transferred, total) =>
			TransferService.update(
				context,
				transferred / (total || 1),
				text('mobile.transfers.progress', { transferred: bytes(transferred), total: bytes(total) })
			),
		end: () => TransferService.end(context),
	};
}
