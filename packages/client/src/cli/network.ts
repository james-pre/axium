import { networkInterfaces } from 'node:os';

/** How often to look for changes, in milliseconds */
const checkInterval = 5000;

function addresses(): string {
	return Object.values(networkInterfaces())
		.flatMap(entries => entries ?? [])
		.filter(({ internal }) => !internal)
		.map(({ address }) => address)
		.sort()
		.join();
}

/** Runs a listener whenever this device's addresses change or it wakes up. */
export function onNetworkChange(listener: () => void): void {
	let known = addresses(),
		checked = Date.now();

	setInterval(() => {
		const current = addresses(),
			now = Date.now();
		const wasAsleep = now - checked > checkInterval * 3;
		checked = now;
		if (current == known && !wasAsleep) return;
		known = current;
		listener();
	}, checkInterval).unref();
}
