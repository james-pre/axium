import { applyModelUpdates, onModelChange } from '@axium/ai/client/live';
import type * as ai from '@axium/ai/common';
import { SvelteMap } from 'svelte/reactivity';

export * from '@axium/ai/client/live';

/** Models that changed since the page loaded, by ID; `null` for removed models */
export const modelUpdates = new SvelteMap<string, ai.Model | null>();

let watching = false;

/** `models` with the live updates received since they were fetched */
export function withUpdates(models: ai.Model[]): ai.Model[] {
	if (!watching) {
		watching = true;
		onModelChange((id, model) => modelUpdates.set(id, model));
	}

	return applyModelUpdates(models, modelUpdates);
}
