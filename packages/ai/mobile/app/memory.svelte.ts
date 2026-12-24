import * as changes from '@axium/ai/client/sync';
import type { List, Updates } from '@axium/ai/memory';
import { fetchAPI } from '@axium/client/requests';
import { sync } from './store.svelte';

/** The user's memories and the state of automatic updates, once loaded */
export const memory = $state<{ list: List | null; updates: Updates | null }>({ list: null, updates: null });

export async function loadMemory(userId: string): Promise<void> {
	const [list, updates] = await Promise.all([
		fetchAPI('GET', 'users/:id/ai/memories', {}, userId),
		fetchAPI('GET', 'users/:id/ai/memory_updates', {}, userId),
	]);
	memory.list = { ...list, memories: changes.withPendingMemories(sync, list.memories) };
	memory.updates = updates;
}

/** Adds a memory, or changes the one with the ID `existing`. */
export async function saveMemory(userId: string, values: changes.MemoryValues, existing: string | null): Promise<void> {
	if (memory.list) memory.list.memories = await changes.saveMemory(sync, userId, memory.list.memories, values, existing);
}

export async function deleteMemory(userId: string, id: string): Promise<void> {
	await changes.deleteMemory(sync, userId, id);
	if (memory.list) memory.list.memories = memory.list.memories.filter(existing => existing.id != id);
}
