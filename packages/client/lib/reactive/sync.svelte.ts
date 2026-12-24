import type { SyncDiff, SyncDiffObject } from '@axium/core';
import { hasActiveInput } from '@axium/client/web/utils';
import { connect } from '@axium/client/socket';
import { applyDiff, onSync, type ApplyDiffOptions, type ObjectType, type SyncedObject, type SyncStore } from '@axium/client/sync';
import { toast } from '@axium/client/toast';
import { debug, errorText } from 'ioium';

/**
 * Keep a list of objects up to date with changes from the server.
 * Pass a function to get the list if it can be replaced.
 */
export function syncObjects<T extends { id: string }>(objects: T[] | (() => T[]), options: ApplyDiffOptions<T> = {}) {
	let deferred: SyncDiffObject[] = [];

	function applySync(diff: SyncDiff): void {
		const updated = [...deferred, ...diff.updated];
		const typing = hasActiveInput();

		deferred = typing ? updated : [];

		applyDiff(typeof objects == 'function' ? objects() : objects, { ...diff, updated: typing ? [] : updated }, options);
	}

	$effect(() => onSync(applySync));

	return function onfocusout() {
		// Focus moves after this event, so wait for it to settle before checking whether the user is still typing
		setTimeout(() => {
			if (deferred.length && !hasActiveInput()) applySync({ created: [], updated: [], deleted: [], index: 0n });
		});
	};
}

export function syncObject<T extends { id: string }>(object: T, onDelete?: () => void, type?: string) {
	let deferred: SyncDiffObject[] = [];

	function applySync(diff: SyncDiff): void {
		if (diff.deleted.includes(object.id)) {
			onDelete?.();
			return;
		}

		const updated = [...deferred, ...diff.updated];
		const typing = hasActiveInput();

		deferred = typing ? updated : [];

		applyDiff([object], { ...diff, created: [], updated: typing ? [] : updated }, { type });
	}

	$effect(() => onSync(applySync));
}

/** The objects of a type in a sync store, which is kept up to date while the component is shown */
export function syncedObjects<T extends ObjectType>(store: SyncStore, type: T): { readonly current: SyncedObject<T>[] } {
	let current = $state.raw(store.get(type));

	$effect(() => {
		const render = () => (current = store.get(type));
		render();
		const stops = [store.onChange(render), store.onRefused(error => toast('error', error)), store.watch()];

		if (!store.options.objects) {
			connect().catch(error => debug('Could not connect for live updates:', errorText(error)));
			store.pull().catch(error => debug('Could not update synced objects:', errorText(error)));
		}
		return () => stops.forEach(stop => stop());
	});

	return {
		get current() {
			return current;
		},
	};
}
