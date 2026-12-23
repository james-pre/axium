package app.axium.audio;

import android.annotation.SuppressLint;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.media.audiofx.AcousticEchoCanceler;
import android.media.audiofx.NoiseSuppressor;
import android.os.Handler;
import android.os.Looper;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/** Records the microphone as mono 16-bit WAV on its own thread. */
public class Recorder {
	public interface Listener {
		/** Runs on the main thread with the root mean square of the latest samples, from 0 to 1 */
		void onLevel(double level);

		/** Runs on the main thread after {@link #stop} with the recording */
		void onStopped(ByteBuffer wav);
	}

	private static final int RATE = 16_000;
	private static final int HEADER_SIZE = 44;
	private static final int SAMPLES_PER_LEVEL = RATE / 20;

	private final AudioRecord source;
	private final Listener listener;
	private final Handler main = new Handler(Looper.getMainLooper());
	private volatile boolean running = true;
	private volatile boolean cancelled = false;

	/** Starts recording, which needs the RECORD_AUDIO permission. */
	@SuppressLint("MissingPermission")
	public Recorder(Listener listener) {
		this.listener = listener;
		int minimum = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
		source = new AudioRecord(
			MediaRecorder.AudioSource.VOICE_RECOGNITION,
			RATE,
			AudioFormat.CHANNEL_IN_MONO,
			AudioFormat.ENCODING_PCM_16BIT,
			Math.max(minimum, RATE)
		);
		if (source.getState() != AudioRecord.STATE_INITIALIZED) {
			source.release();
			throw new IllegalStateException("The microphone is unavailable");
		}

		if (AcousticEchoCanceler.isAvailable()) enable(AcousticEchoCanceler.create(source.getAudioSessionId()));
		if (NoiseSuppressor.isAvailable()) enable(NoiseSuppressor.create(source.getAudioSessionId()));

		source.startRecording();
		new Thread(this::run, "Recorder").start();
	}

	private static void enable(android.media.audiofx.AudioEffect effect) {
		if (effect != null) effect.setEnabled(true);
	}

	/** Ends the recording and passes it to the listener. */
	public void stop() {
		running = false;
	}

	/** Ends the recording and discards it. */
	public void cancel() {
		cancelled = true;
		running = false;
	}

	private void run() {
		ByteArrayOutputStream recorded = new ByteArrayOutputStream();
		short[] samples = new short[SAMPLES_PER_LEVEL];
		ByteBuffer bytes = ByteBuffer.allocate(samples.length * 2).order(ByteOrder.LITTLE_ENDIAN);

		while (running) {
			int count = source.read(samples, 0, samples.length);
			if (count <= 0) break;

			double sum = 0;
			bytes.clear();
			for (int i = 0; i < count; i++) {
				double sample = samples[i] / 32768.0;
				sum += sample * sample;
				bytes.putShort(samples[i]);
			}
			recorded.write(bytes.array(), 0, count * 2);

			double level = Math.sqrt(sum / count);
			main.post(() -> {
				if (running) listener.onLevel(level);
			});
		}

		source.stop();
		source.release();
		if (cancelled) return;

		ByteBuffer wav = toWav(recorded.toByteArray());
		main.post(() -> listener.onStopped(wav));
	}

	private static ByteBuffer toWav(byte[] samples) {
		ByteBuffer wav = ByteBuffer.allocateDirect(HEADER_SIZE + samples.length).order(ByteOrder.LITTLE_ENDIAN);
		wav.put("RIFF".getBytes()).putInt(HEADER_SIZE - 8 + samples.length);
		wav.put("WAVEfmt ".getBytes()).putInt(16).putShort((short) 1).putShort((short) 1);
		wav.putInt(RATE).putInt(RATE * 2).putShort((short) 2).putShort((short) 16);
		wav.put("data".getBytes()).putInt(samples.length).put(samples);
		wav.rewind();
		return wav;
	}
}
