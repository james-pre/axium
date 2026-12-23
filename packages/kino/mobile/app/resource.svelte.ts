import { errorMessage } from '@axium/mobile/ui';
import { store } from './store.svelte';

/** Something loaded for a screen, which is loaded again when the library changes. Has to be created while a component is. */
export class Resource<T> {
	value = $state.raw<T | null>(null);
	error = $state<string | null>(null);
	loading = $state(false);

	private latest = 0;

	constructor(private readonly get: () => Promise<T>) {
		$effect(() => {
			void store.version;
			void this.load();
		});
	}

	/** Keeps what was loaded before when this fails, such as offline. */
	async load(): Promise<void> {
		const id = ++this.latest;
		this.loading = true;
		try {
			const value = await this.get();
			if (id != this.latest) return;
			this.value = value;
			this.error = null;
		} catch (thrown) {
			if (id == this.latest) this.error = errorMessage(thrown);
		} finally {
			if (id == this.latest) this.loading = false;
		}
	}
}
