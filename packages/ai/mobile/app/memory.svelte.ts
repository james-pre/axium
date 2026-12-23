import type { List, Node, Updates } from '@axium/ai/memory';
import { fetchAPI } from '@axium/client/requests';

/** The user's memories and the state of automatic updates, once loaded */
export const memory = $state<{ list: List | null; updates: Updates | null }>({ list: null, updates: null });

export async function loadMemory(userId: string): Promise<void> {
	[memory.list, memory.updates] = await Promise.all([
		fetchAPI('GET', 'users/:id/ai/memories', {}, userId),
		fetchAPI('GET', 'users/:id/ai/memory_updates', {}, userId),
	]);
}

function setMemories(memories: Node[]): void {
	if (memory.list) memory.list.memories = memories.sort((first, second) => first.id.localeCompare(second.id));
}

interface MemoryValues {
	id: string;
	description: string;
	content: string;
}

/** Adds a memory, or changes the one with the ID `existing`. */
export async function saveMemory(userId: string, values: MemoryValues, existing: string | null): Promise<void> {
	const saved = existing
		? await fetchAPI('PATCH', 'users/:id/ai/memories/:memory', values, userId, existing)
		: await fetchAPI('PUT', 'users/:id/ai/memories', values, userId);
	setMemories([...(memory.list?.memories ?? []).filter(({ id }) => id != existing), saved]);
}

export async function deleteMemory(userId: string, id: string): Promise<void> {
	await fetchAPI('DELETE', 'users/:id/ai/memories/:memory', {}, userId, id);
	setMemories((memory.list?.memories ?? []).filter(existing => existing.id != id));
}
