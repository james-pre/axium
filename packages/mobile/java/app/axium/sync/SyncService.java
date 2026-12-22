package app.axium.sync;

import android.app.Service;
import android.content.Intent;
import android.os.IBinder;

/** Gives Android access to the {@link SyncAdapter}. */
public final class SyncService extends Service {
	private SyncAdapter adapter;

	@Override
	public void onCreate() {
		super.onCreate();
		adapter = new SyncAdapter(getApplicationContext());
	}

	@Override
	public IBinder onBind(Intent intent) {
		return adapter.getSyncAdapterBinder();
	}
}
