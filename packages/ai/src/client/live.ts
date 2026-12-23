import type * as ai from '../common.js';
import type * as memory from '../memory.js';
import { addListener, connect, onConnect } from '@axium/client/socket';

export interface ConversationWatcher {
	message(message: ai.Message): void;
	delta(delta: ai.Delta): void;
	/** Messages were deleted, e.g. those after an edited message */
	remove(ids: string[]): void;
	/** Updates sent while disconnected were missed */
	reconnect(): void;
}

/** @param model The changed model, or `null` once it is removed */
export type ModelListener = (id: string, model: ai.Model | null) => void;

const watchers = new Map<string, Set<ConversationWatcher>>();

const conversationListeners = new Set<(conversation: ai.Conversation) => void>();

const memoryUpdateListeners = new Set<(status: memory.Updates) => void>();

const modelListeners = new Set<ModelListener>();

let listening = false;

/** Starts receiving live updates. Safe to call more than once. */
export function listen(): void {
	if (listening) return;
	listening = true;

	addListener('ai.message', message => {
		for (const watcher of watchers.get(message.conversationId) ?? []) watcher.message(message);
	});

	addListener('ai.delta', delta => {
		for (const watcher of watchers.get(delta.conversationId) ?? []) watcher.delta(delta);
	});

	addListener('ai.message.remove', ({ conversationId, ids }) => {
		for (const watcher of watchers.get(conversationId) ?? []) watcher.remove(ids);
	});

	addListener('ai.conversation', conversation => {
		for (const listener of conversationListeners) listener(conversation);
	});

	addListener('ai.memory_updates', status => {
		for (const listener of memoryUpdateListeners) listener(status);
	});

	addListener('ai.model', model => {
		for (const listener of modelListeners) listener(model.id, model);
	});

	addListener('ai.model.remove', id => {
		for (const listener of modelListeners) listener(id, null);
	});

	onConnect(() => {
		for (const set of watchers.values()) for (const watcher of set) watcher.reconnect();
	});

	void connect().catch(() => null);
}

/**
 * Receive changes to the current user's conversations.
 * @returns a function that stops listening
 */
export function onConversationChange(listener: (conversation: ai.Conversation) => void): () => void {
	listen();
	conversationListeners.add(listener);
	return () => conversationListeners.delete(listener);
}

/**
 * Receive the state of the current user's periodic memory updates when an update starts or finishes.
 * @returns a function that stops listening
 */
export function onMemoryUpdates(listener: (status: memory.Updates) => void): () => void {
	listen();
	memoryUpdateListeners.add(listener);
	return () => memoryUpdateListeners.delete(listener);
}

/**
 * Receive models as they change.
 * @returns a function that stops listening
 */
export function onModelChange(listener: ModelListener): () => void {
	listen();
	modelListeners.add(listener);
	return () => modelListeners.delete(listener);
}

/** `models` with changes received since they were fetched, where removed models are `null` */
export function applyModelUpdates(models: ai.Model[], updates: ReadonlyMap<string, ai.Model | null>): ai.Model[] {
	const updated: ai.Model[] = [];
	for (const model of models) {
		const update = updates.get(model.id);
		if (update !== null) updated.push(update ?? model);
	}

	for (const [id, update] of updates) {
		if (update && !models.some(model => model.id == id)) updated.push(update);
	}

	return updated;
}

/**
 * Receive live updates to a conversation's messages.
 * @returns a function that stops watching
 */
export function watchConversation(id: string, watcher: ConversationWatcher): () => void {
	listen();

	const set = watchers.get(id) ?? new Set();
	set.add(watcher);
	watchers.set(id, set);

	return () => {
		set.delete(watcher);
		if (!set.size) watchers.delete(id);
	};
}
