import type * as ai from '../common.js';
import { fetchAPI } from '@axium/client/requests';
import { addListener, connect, onConnect } from '@axium/client/socket';
import * as format from 'utilium/format';

export interface TimerOptions {
	/** Running timers by ID, which may be reactive */
	running: Map<string, ai.Timer>;
	/** Timers that ended while the app was open and haven't been dismissed, by ID */
	finished: Map<string, ai.Timer>;
	/** Runs when a timer ends */
	onfinish(this: void): void;
	/** Runs when every finished timer has been dismissed */
	ondismiss(this: void): void;
	/** Runs with the user's running timers when they are loaded or change */
	onchange?(this: void, timers: ai.Timer[]): void;
}

/** Follows the user's timers */
export class Timers {
	protected userId?: string;
	protected listening = false;

	constructor(readonly options: TimerOptions) {}

	protected changed(): void {
		this.options.onchange?.([...this.options.running.values()]);
	}

	protected async refresh(): Promise<void> {
		if (!this.userId) return;
		const timers = await fetchAPI('GET', 'users/:id/ai/timers', {}, this.userId);
		const { running } = this.options;
		running.clear();
		for (const timer of timers) running.set(timer.id, timer);
		this.changed();
	}

	/** Starts tracking the user's timers. Safe to call more than once. */
	use(userId: string): void {
		if (this.userId != userId) {
			this.userId = userId;
			void this.refresh().catch(() => null);
		}

		if (this.listening) return;
		this.listening = true;

		const { running, finished } = this.options;

		addListener('ai.timer', timer => {
			running.set(timer.id, timer);
			this.changed();
		});

		addListener('ai.timer.remove', ({ id, done }) => {
			const timer = running.get(id);
			running.delete(id);
			this.changed();
			if (!done || !timer) return;
			finished.set(id, timer);
			this.options.onfinish();
		});

		onConnect(() => void this.refresh().catch(() => null));
		void connect().catch(() => null);
	}

	async cancel(id: string): Promise<void> {
		if (!this.userId) return;
		await fetchAPI('DELETE', 'users/:id/ai/timers/:timer', {}, this.userId, id);
		this.options.running.delete(id);
		this.changed();
	}

	dismiss(id: string): void {
		this.options.finished.delete(id);
		if (!this.options.finished.size) this.options.ondismiss();
	}
}

export function sortTimers(timers: Iterable<ai.Timer>): ai.Timer[] {
	return Array.from(timers).sort((first, second) => first.ends.getTime() - second.ends.getTime());
}

/**
 * How long a timer has left
 * @param now In milliseconds since the epoch
 */
export function timeLeft(timer: ai.Timer, now: number): string {
	return format.duration(Math.max(Math.ceil((timer.ends.getTime() - now) / 1000), 0));
}
