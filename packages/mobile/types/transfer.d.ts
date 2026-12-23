declare namespace app.axium.transfer {
	class TransferService {
		static show(
			context: android.content.Context,
			notification: android.app.Notification.Builder,
			cancelText: string,
			cancel: java.lang.Runnable
		): void;
		static update(context: android.content.Context, progress: number, text: string): void;
		static end(context: android.content.Context): void;
	}
}
