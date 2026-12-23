package app.axium.transfer;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

/** Keeps the app running in the background during a transfer, showing its progress in a notification. */
public final class TransferService extends Service {
	private static final int NOTIFICATION_ID = 0x7f01;
	private static final int STEPS = 1000;
	private static final String ACTION_CANCEL = "app.axium.transfer.CANCEL";

	/** The notification's fixed parts, and what its button does */
	private static Notification.Builder builder;
	private static Runnable onCancel;
	private static boolean running;

	/** Starts showing a transfer. The builder needs a channel and an icon. */
	public static void show(Context context, Notification.Builder notification, String cancelText, Runnable cancel) {
		Intent intent = new Intent(context, TransferService.class);
		PendingIntent cancelIntent = PendingIntent.getService(
			context, 0, new Intent(intent).setAction(ACTION_CANCEL), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

		onCancel = cancel;
		builder = notification
			.setOngoing(true)
			.setOnlyAlertOnce(true)
			.setProgress(STEPS, 0, true)
			.addAction(new Notification.Action.Builder(null, cancelText, cancelIntent).build());

		context.startForegroundService(intent);
	}

	/** Updates the shown progress, from 0 to 1. */
	public static void update(Context context, double progress, String text) {
		if (builder == null) return;
		builder.setProgress(STEPS, (int) (progress * STEPS), false).setContentText(text);
		if (running) context.getSystemService(NotificationManager.class).notify(NOTIFICATION_ID, builder.build());
	}

	public static void end(Context context) {
		builder = null;
		onCancel = null;
		if (running) context.stopService(new Intent(context, TransferService.class));
	}

	@Override
	public int onStartCommand(Intent intent, int flags, int startId) {
		if (intent != null && ACTION_CANCEL.equals(intent.getAction())) {
			if (onCancel != null) onCancel.run();
			return START_NOT_STICKY;
		}

		boolean ended = builder == null;
		// Android requires a service started this way to show a notification, even if it stops right away
		Notification notification = ended ? placeholder() : builder.build();
		if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
		else startForeground(NOTIFICATION_ID, notification);

		running = true;
		if (ended) stopSelf();
		return START_NOT_STICKY;
	}

	private Notification placeholder() {
		return new Notification.Builder(this, getSystemService(NotificationManager.class).getNotificationChannels().get(0).getId())
			.setSmallIcon(getApplicationInfo().icon)
			.build();
	}

	/** Android limits how long this kind of service can run, after which the transfer goes on without it. */
	@Override
	public void onTimeout(int startId, int fgsType) {
		stopSelf();
	}

	@Override
	public void onDestroy() {
		running = false;
	}

	@Override
	public IBinder onBind(Intent intent) {
		return null;
	}
}
