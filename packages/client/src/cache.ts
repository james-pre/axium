import * as zt from '@james-pre/zod-temporal';
import * as z from 'zod';

export interface CacheOptions {
	/** Maximum number of items the cache can hold */
	itemLimit: number;

	/** How long items stay valid, or `null` to keep them until they are invalidated */
	ttl: Temporal.DurationLike | null;
}

const defaultCacheOptions: CacheOptions = {
	itemLimit: 10_000,
	ttl: { hours: 1 },
};

export const CacheData = z.record(
	z.string(),
	z.looseObject({
		$timestamp: zt.instant(),
	})
);

export interface CacheData<V> extends Record<string, V & { $timestamp: Temporal.Instant }> {}

function isThenable(value: unknown): value is PromiseLike<unknown> {
	return !!(value && typeof value == 'object' && 'then' in value && typeof value.then == 'function');
}

const kTimestamp = Symbol('kTimestamp');

function withTimestamp<T>(value: T, timestamp: Temporal.Instant = Temporal.Now.instant()): T & { [kTimestamp]: Temporal.Instant } {
	Object.defineProperty(value, kTimestamp, {
		value: timestamp,
		enumerable: false,
		configurable: false,
		writable: false,
	});
	return value as T & { [kTimestamp]: Temporal.Instant };
}

/**
 * Cache some arbitrary operation.
 * This is primarily intended for de-duplicating API requests
 */
export class Cache<Keys extends string[], V extends object> {
	protected items = new Map<string, V & { [kTimestamp]: Temporal.Instant }>();
	protected pending = new Map<string, Promise<V>>();
	public readonly options: CacheOptions;

	private onWrite?: (data: CacheData<V>) => void;

	constructor(
		/**
		 * Function to run when there is a cache miss
		 * @
		 */
		protected readonly miss: (...keys: Keys) => V | Promise<V>,
		options: Partial<CacheOptions> = {}
	) {
		this.options = { ...defaultCacheOptions, ...options };
	}

	protected key(keys: Keys): string {
		return keys.join(':');
	}

	public get size(): number {
		return this.items.size;
	}

	protected valid(timestamp?: Temporal.Instant) {
		if (!this.options.ttl || !timestamp) return true;
		const age = Temporal.Now.instant().since(timestamp);
		return Temporal.Duration.compare(age, this.options.ttl) < 0;
	}

	protected write(key: string, value: V | Promise<V>) {
		if (isThenable(value)) {
			this.pending.set(key, value);
			value.then(
				resolved => {
					this.write(key, resolved);
					this.pending.delete(key);
				},
				() => this.pending.delete(key)
			);
			return;
		}

		if (this.items.size >= this.options.itemLimit) {
			const [key] = this.items.entries().next().value!;
			this.items.delete(key);
		}

		this.items.set(key, withTimestamp(value));
		this.onWrite?.(this.toJSON());
	}

	public get(...keys: Keys): V | Promise<V> {
		const key = this.key(keys);
		const pending = this.pending.get(key);
		if (pending) return pending;
		const cached = this.items.get(key);
		if (cached) {
			if (this.valid(cached[kTimestamp])) return cached;
			this.items.delete(key);
		}
		const result = this.miss(...keys);
		this.write(key, result);
		return result;
	}

	public set(...args: [...keys: Keys, value: V | Promise<V>]) {
		const value = args.pop() as V | Promise<V>;
		const key = this.key(args as any);
		this.write(key, value);
	}

	public invalidate(...keys: Keys): void {
		this.items.delete(this.key(keys));
	}

	public persist(onWrite: (data: CacheData<V>) => void, existingContent?: Record<string, V & { $timestamp?: Temporal.Instant }>): void {
		this.onWrite = onWrite;

		if (!existingContent) return;

		for (const [key, value] of Object.entries(existingContent)) {
			const { $timestamp = Temporal.Now.instant() } = value;

			if (!this.valid($timestamp)) continue;

			delete value.$timestamp;

			this.items.set(key, withTimestamp(value, $timestamp));
		}
	}

	public toJSON(): CacheData<V> {
		return Object.fromEntries(this.items.entries().map(([k, v]) => [k, { ...v, $timestamp: v[kTimestamp] }]));
	}
}

export default Cache;
