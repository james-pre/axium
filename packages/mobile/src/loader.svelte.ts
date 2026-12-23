import { errorMessage } from './ui';

/** Runs something that loads content, keeping track of whether it is running and why it failed */
export class Loader {
	loading = $state(false);
	error = $state<string | null>(null);

	constructor(protected readonly action: () => Promise<unknown>) {}

	run = async (): Promise<void> => {
		this.loading = true;
		this.error = null;
		try {
			await this.action();
		} catch (thrown) {
			this.error = errorMessage(thrown);
		} finally {
			this.loading = false;
		}
	};
}
