package app.axium.contacts;

import android.accounts.Account;
import android.content.AbstractThreadedSyncAdapter;
import android.content.ContentProviderClient;
import android.content.ContentResolver;
import android.content.Context;
import android.content.SyncResult;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/** Runs the app's sync when Android asks for one, such as after a contact is edited in another app. */
public final class ContactsSyncAdapter extends AbstractThreadedSyncAdapter {
	/** Runs a sync on the main thread and completes it when it ends. */
	public interface Listener {
		void onSync(Completion completion);
	}

	/** Tells Android how a sync ended. */
	public static final class Completion {
		private final CountDownLatch done = new CountDownLatch(1);
		private volatile boolean successful = false;

		public void complete(boolean successful) {
			this.successful = successful;
			done.countDown();
		}
	}

	/** In minutes */
	private static final long TIMEOUT = 5;

	private static volatile Listener listener;

	public static void setListener(Listener value) {
		listener = value;
	}

	ContactsSyncAdapter(Context context) {
		super(context, false);
	}

	@Override
	public void onPerformSync(Account account, Bundle extras, String authority, ContentProviderClient provider, SyncResult result) {
		if (extras.getBoolean(ContentResolver.SYNC_EXTRAS_INITIALIZE, false)) {
			if (ContentResolver.getIsSyncable(account, authority) < 0) ContentResolver.setIsSyncable(account, authority, 0);
			return;
		}

		Listener current = listener;
		if (current == null) return;

		Completion completion = new Completion();
		new Handler(Looper.getMainLooper()).post(() -> current.onSync(completion));

		try {
			if (completion.done.await(TIMEOUT, TimeUnit.MINUTES) && completion.successful) return;
			result.stats.numIoExceptions++;
		} catch (InterruptedException exception) {
			Thread.currentThread().interrupt();
		}
	}
}
