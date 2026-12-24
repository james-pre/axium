import { withPendingMemories } from '@axium/ai/client/sync';
import { fetchAPI } from '@axium/client/requests';

export async function load({ parent }) {
	const { session, sync } = await parent();
	const [memories, updates] = await Promise.all([
		fetchAPI('GET', 'users/:id/ai/memories', {}, session.userId),
		fetchAPI('GET', 'users/:id/ai/memory_updates', {}, session.userId),
	]);
	return { memories: { ...memories, memories: withPendingMemories(sync, memories.memories) }, updates };
}
