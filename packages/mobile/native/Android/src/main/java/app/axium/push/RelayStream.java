package app.axium.push;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * Holds a connection to an Axium server's push relay stream on a background thread, reconnecting when it is lost.
 * Listener methods are called on the main thread.
 */
public final class RelayStream {
	public interface Listener {
		void onOpen();
		void onMessage(String line);
		void onError(int status, String message);
	}

	private static final int connectTimeout = 30_000;
	private static final long minimumBackoff = 2_000;
	private static final long maximumBackoff = 600_000;
	private static final long wakeLockTimeout = 10_000;

	private final URL url;
	private final Listener listener;
	private final ConnectivityManager connectivity;
	private final PowerManager.WakeLock wakeLock;
	private final Handler mainThread = new Handler(Looper.getMainLooper());

	private volatile String token;
	private volatile boolean running;
	private volatile HttpURLConnection connection;
	private volatile long backoff = minimumBackoff;
	/** How long to wait for data before treating the connection as lost, in milliseconds */
	private volatile int readTimeout = 660_000;
	private Thread thread;
	private Network network;

	private final ConnectivityManager.NetworkCallback networkCallback = new ConnectivityManager.NetworkCallback() {
		@Override
		public void onAvailable(Network available) {
			boolean changed = network != null && !network.equals(available);
			network = available;
			if (changed || connection == null) reconnect();
		}
	};

	public RelayStream(Context context, String url, String token, Listener listener) throws IOException {
		this.url = new URL(url);
		this.token = token;
		this.listener = listener;
		this.connectivity = context.getSystemService(ConnectivityManager.class);
		PowerManager power = context.getSystemService(PowerManager.class);
		this.wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "axium:push");
		this.wakeLock.setReferenceCounted(false);
	}

	public synchronized void start() {
		if (running) return;
		running = true;
		thread = new Thread(this::run, "axium-push");
		thread.start();
		connectivity.registerDefaultNetworkCallback(networkCallback, mainThread);
	}

	public synchronized void stop() {
		if (!running) return;
		running = false;
		connectivity.unregisterNetworkCallback(networkCallback);
		disconnect();
		thread.interrupt();
	}

	public void setToken(String token) {
		this.token = token;
	}

	/** Drops the current connection, if any, and connects again right away. */
	public synchronized void reconnect() {
		if (!running) return;
		backoff = minimumBackoff;
		disconnect();
		thread.interrupt();
	}

	private void disconnect() {
		HttpURLConnection current = connection;
		if (current != null) current.disconnect();
	}

	private void run() {
		while (running) {
			try {
				stream();
			} catch (IOException e) {
				if (running) report(0, e.toString());
			}

			if (!running) return;

			try {
				Thread.sleep(backoff);
				backoff = Math.min(backoff * 2, maximumBackoff);
			} catch (InterruptedException e) {
				Thread.interrupted();
			}
		}
	}

	private void stream() throws IOException {
		HttpURLConnection current = (HttpURLConnection) url.openConnection();
		connection = current;
		try {
			current.setConnectTimeout(connectTimeout);
			current.setReadTimeout(readTimeout);
			current.setRequestProperty("Authorization", "Bearer " + token);
			current.setRequestProperty("Accept", "application/x-ndjson");

			int status = current.getResponseCode();
			if (status != HttpURLConnection.HTTP_OK) {
				report(status, current.getResponseMessage());
				if (status == HttpURLConnection.HTTP_UNAUTHORIZED || status == HttpURLConnection.HTTP_NOT_FOUND) running = false;
				return;
			}

			BufferedReader reader = new BufferedReader(new InputStreamReader(current.getInputStream(), StandardCharsets.UTF_8));
			readHello(reader.readLine());
			backoff = minimumBackoff;
			mainThread.post(listener::onOpen);

			String line;
			while (running && (line = reader.readLine()) != null) {
				if (line.isEmpty()) continue;
				wakeLock.acquire(wakeLockTimeout);
				String message = line;
				mainThread.post(() -> listener.onMessage(message));
			}

			if (running) report(0, "Connection closed");
		} finally {
			connection = null;
			current.disconnect();
		}
	}

	private void readHello(String line) throws IOException {
		if (line == null) throw new IOException("Connection closed");
		try {
			int keepalive = new JSONObject(line).getInt("keepalive");
			readTimeout = keepalive * 2_000 + connectTimeout;
		} catch (JSONException e) {
			throw new IOException("Invalid relay stream", e);
		}
	}

	private void report(int status, String message) {
		mainThread.post(() -> listener.onError(status, message));
	}
}
