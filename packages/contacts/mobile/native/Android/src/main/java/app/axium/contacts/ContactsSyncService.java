package app.axium.contacts;

import android.app.Service;
import android.content.Intent;
import android.os.IBinder;

/** Gives Android access to the {@link ContactsSyncAdapter}. */
public final class ContactsSyncService extends Service {
	private ContactsSyncAdapter adapter;

	@Override
	public void onCreate() {
		super.onCreate();
		adapter = new ContactsSyncAdapter(getApplicationContext());
	}

	@Override
	public IBinder onBind(Intent intent) {
		return adapter.getSyncAdapterBinder();
	}
}
