declare namespace app.axium.contacts {
	class ContactsSyncAdapter {
		static setListener(listener: ContactsSyncAdapter.Listener): void;
	}

	namespace ContactsSyncAdapter {
		class Listener {
			constructor(implementation: { onSync(completion: Completion): void });
		}

		class Completion {
			complete(successful: boolean): void;
		}
	}
}
