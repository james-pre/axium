declare namespace app.axium.sync {
	class SyncAdapter {
		static setListener(listener: SyncAdapter.Listener): void;
	}

	namespace SyncAdapter {
		class Listener {
			constructor(implementation: { onSync(completion: Completion): void });
		}

		class Completion {
			complete(successful: boolean): void;
		}
	}
}
