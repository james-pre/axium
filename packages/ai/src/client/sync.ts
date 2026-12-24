import { fetchAPI } from '@axium/client/requests';
import { defineChange, deleted, saved, schemas, type SyncStore } from '@axium/client/sync';
import * as z from 'zod';
import { Conversation, ConversationInit, MessageInit, type Message } from '../common.js';
import * as memory from '../memory.js';

declare module '@axium/client/sync' {
	interface $Objects {
		ai_conversations: Conversation;
	}
}

schemas.set('ai_conversations', Conversation);

/** The types a sync store needs for the functions here */
export const syncedTypes = ['ai_conversations'];

const ConversationOptions = ConversationInit.pick({ model: true }).required().extend({ reasoning: Conversation.shape.reasoning });

const create = defineChange('ai.create_conversation', {
	input: ConversationOptions.extend({ id: z.uuid(), userId: z.uuid() }),
	apply(objects, { model, ...input }, time) {
		objects.put('ai_conversations', {
			...input,
			model: model ?? null,
			title: '',
			created: time,
			modified: time,
			allowedTools: [],
			grants: {},
			tainted: false,
		});
	},
	async send({ userId, ...init }) {
		const conversation = await fetchAPI('PUT', 'users/:id/ai/conversations', init, userId);
		return { ...saved('ai_conversations', conversation), id: conversation.id };
	},
});

const update = defineChange('ai.update_conversation', {
	input: z.object({ id: z.uuid(), changes: ConversationInit }),
	apply(objects, { id, changes }) {
		const conversation = objects.find('ai_conversations', id);
		if (!conversation) return;
		const model = changes.model === undefined ? conversation.model : changes.model;
		objects.put('ai_conversations', { ...conversation, ...changes, model });
	},
	async send({ id, changes }) {
		return saved('ai_conversations', await fetchAPI('PATCH', 'ai/conversations/:id', changes, id));
	},
	merge(previous, next) {
		if (previous.id == next.id) return { id: next.id, changes: { ...previous.changes, ...next.changes } };
	},
});

const remove = defineChange('ai.delete_conversation', {
	input: z.object({ id: z.uuid() }),
	apply: (objects, { id }) => objects.remove(id),
	send: ({ id }) => deleted(fetchAPI('DELETE', 'ai/conversations/:id', {}, id), id),
});

/** How long to wait before checking again whether a conversation's response is finished, in milliseconds */
const responseInterval = 3000;

const send = defineChange('ai.send_message', {
	input: z.object({ id: z.uuid(), conversationId: z.uuid(), content: MessageInit.shape.content }),
	apply(objects, { conversationId, content }, modified) {
		const conversation = objects.find('ai_conversations', conversationId);
		if (conversation) objects.put('ai_conversations', { ...conversation, modified, title: conversation.title || content.slice(0, 60) });
	},
	async send({ conversationId, ...init }) {
		while (true) {
			try {
				await fetchAPI('PUT', 'ai/conversations/:id', init, conversationId);
				return {};
			} catch (error: any) {
				if (error?.status != 409) throw error;
			}
			const { promise, resolve } = Promise.withResolvers<void>();
			setTimeout(resolve, responseInterval);
			await promise;
		}
	},
});

/** Creates an empty conversation, returning its ID. */
export async function createConversation(sync: SyncStore, userId: string, options: z.infer<typeof ConversationOptions>): Promise<string> {
	const id = crypto.randomUUID();
	await sync.change(create, { ...options, id, userId });
	return sync.currentId(id);
}

export async function updateConversation(sync: SyncStore, id: string, changes: ConversationInit): Promise<void> {
	await sync.change(update, { id, changes });
}

export async function deleteConversation(sync: SyncStore, id: string): Promise<void> {
	await sync.change(remove, { id });
}

/** Sends a message once there is a connection and the conversation's last response is finished. */
export async function sendLater(sync: SyncStore, conversationId: string, id: string, content: string): Promise<void> {
	await sync.change(send, { id, conversationId, content });
}

/** Whether the server doesn't have a conversation yet */
export function isUnsent(sync: SyncStore, conversationId: string): boolean {
	return sync.pendingOf(create).some(({ input }) => input.id == conversationId);
}

/** The messages of a conversation that the server doesn't have yet, oldest first */
export function unsentMessages(sync: SyncStore, conversationId: string): Message[] {
	return sync
		.pendingOf(send)
		.filter(({ input }) => input.conversationId == conversationId)
		.map(({ input, time }) => ({
			...input,
			created: time,
			role: 'user',
			reasoning: null,
			toolCalls: null,
			toolCallId: null,
			status: 'done',
			error: null,
			usage: null,
			voice: false,
			attachments: null,
			compaction: null,
			grantRequest: null,
		}));
}

const MemoryValues = memory.Init.pick({ id: true, description: true, content: true });
export interface MemoryValues extends z.infer<typeof MemoryValues> {}

/** Whether the server already has a memory with these values, such as when the response to saving it was lost */
async function hasMemory(userId: string, { id, description, content }: MemoryValues): Promise<boolean> {
	const existing = await fetchAPI('GET', 'users/:id/ai/memories/:memory', {}, userId, id).catch(() => null);
	return existing?.description == description && existing.content == content;
}

const saveMemoryChange = defineChange('ai.save_memory', {
	input: z.object({ userId: z.uuid(), existing: memory.Id.nullable(), values: MemoryValues }),
	apply() {},
	async send({ userId, existing, values }) {
		try {
			if (existing) await fetchAPI('PATCH', 'users/:id/ai/memories/:memory', values, userId, existing);
			else await fetchAPI('PUT', 'users/:id/ai/memories', values, userId);
		} catch (error: any) {
			if (![404, 409].includes(error?.status) || !(await hasMemory(userId, values))) throw error;
		}
		return {};
	},
});

const deleteMemoryChange = defineChange('ai.delete_memory', {
	input: z.object({ userId: z.uuid(), id: memory.Id }),
	apply() {},
	send: ({ userId, id }) => deleted(fetchAPI('DELETE', 'users/:id/ai/memories/:memory', {}, userId, id)),
});

function withSavedMemory(
	memories: memory.Node[],
	{ userId, existing, values }: z.infer<typeof saveMemoryChange.input>,
	time: Date
): memory.Node[] {
	const previous = memories.find(({ id }) => id == existing);
	const node: memory.Node = { source: 'user', conversationId: null, created: time, ...previous, ...values, userId, modified: time };
	const others = memories.filter(({ id }) => id != existing && id != values.id);
	return [...others, node].sort((first, second) => first.id.localeCompare(second.id));
}

/** Makes the changes the server doesn't have yet to its memories. */
export function withPendingMemories(sync: SyncStore, memories: memory.Node[]): memory.Node[] {
	const changes = [
		...sync.pendingOf(saveMemoryChange).map(({ input, time }) => ({
			time,
			apply: (list: memory.Node[]) => withSavedMemory(list, input, time),
		})),
		...sync.pendingOf(deleteMemoryChange).map(({ input, time }) => ({
			time,
			apply: (list: memory.Node[]) => list.filter(({ id }) => id != input.id),
		})),
	];
	return changes.sort((first, second) => +first.time - +second.time).reduce((list, { apply }) => apply(list), memories);
}

/**
 * Adds a memory, or changes the one with the ID `existing`.
 * @returns `memories` with the change
 */
export async function saveMemory(
	sync: SyncStore,
	userId: string,
	memories: memory.Node[],
	values: MemoryValues,
	existing: string | null
): Promise<memory.Node[]> {
	const input = { userId, existing, values };
	await sync.change(saveMemoryChange, input);
	return withSavedMemory(memories, input, new Date());
}

export async function deleteMemory(sync: SyncStore, userId: string, id: string): Promise<void> {
	await sync.change(deleteMemoryChange, { userId, id });
}
