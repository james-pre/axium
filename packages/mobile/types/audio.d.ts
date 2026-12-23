declare namespace app.axium.audio {
	class Recorder {
		constructor(listener: Recorder.Listener);
		stop(): void;
		cancel(): void;
	}

	namespace Recorder {
		class Listener {
			constructor(implementation: { onLevel(level: number): void; onStopped(wav: java.nio.ByteBuffer): void });
		}
	}
}
