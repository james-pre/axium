import { applyModelUpdates, onModelChange } from '@axium/ai/client/live';
import * as ai from '@axium/ai/common';
import * as preferences from '@axium/client/preferences';
import { fetchAPI } from '@axium/client/requests';
import type { SyncStore } from '@axium/client/sync';
import type { AccountInfo } from '@axium/mobile/account';
import { forgetConversation, savedSetup, saveSetup, useSaved, type Setup } from './saved';
import { conversationSync } from './sync';
import timers from './timers.svelte';
import voice from './voice.svelte';

export const store = $state<{
	/** Most recently used first */
	conversations: ai.Conversation[];
	/** Whether the conversations are known */
	ready: boolean;
	setup: Setup | null;
}>({ conversations: [], ready: false, setup: null });

let sync: SyncStore | undefined;

let userId = '';

function render(): void {
	const conversations = sync?.get('ai_conversations') ?? [];
	store.conversations = conversations.sort((first, second) => +second.modified - +first.modified);
	store.ready = !!sync?.ready;
}

function setModels(models: ai.Models): void {
	if (!store.setup) return;
	store.setup.models = models;
	voice.useModels(models);
}

/** Gets the models, roles and memory use again. */
export async function loadModels(): Promise<void> {
	setModels(await fetchAPI('GET', 'ai/models'));
}

/** Gets what the server allows and prefers. */
export async function loadSetup(): Promise<void> {
	const [models, aiPreferences, sandbox, session] = await Promise.all([
		fetchAPI('GET', 'ai/models'),
		preferences.get(userId, 'ai'),
		fetchAPI('GET', 'ai/sandbox'),
		fetchAPI('GET', 'session'),
	]);
	store.setup = { models, preferences: aiPreferences, sandbox: sandbox.available, isAdmin: !!session.user.isAdmin };
	voice.useModels(models);
	saveSetup(store.setup);
}

/**
 * Shows the account's conversations, starting with the ones saved on the device.
 * @returns a function that stops showing changes
 */
export function openStore(account: AccountInfo): () => void {
	({ userId } = account);
	useSaved(account);
	sync = conversationSync(account);
	store.setup = savedSetup();
	if (store.setup) voice.useModels(store.setup.models);
	render();
	timers.use(userId);

	const stopSync = sync.onChange(render);
	const stopModels = onModelChange((id, model) => {
		const current = store.setup?.models;
		if (current) setModels({ ...current, models: applyModelUpdates(current.models, new Map([[id, model]])) });
	});

	return () => {
		stopSync();
		stopModels();
	};
}

function write<T>(change: () => Promise<T>): Promise<T> {
	return sync ? sync.write(change) : change();
}

export function findConversation(id: string): ai.Conversation | undefined {
	return store.conversations.find(conversation => conversation.id == id);
}

export async function createConversation(model: string, reasoning: string): Promise<ai.Conversation> {
	const created = await write(() => fetchAPI('PUT', 'users/:id/ai/conversations', { model: model || undefined, reasoning }, userId));
	sync?.put('ai_conversations', created);
	return created;
}

export async function updateConversation(id: string, changes: ai.ConversationInit): Promise<void> {
	const updated = await write(() => fetchAPI('PATCH', 'ai/conversations/:id', changes, id));
	sync?.put('ai_conversations', updated);
}

export async function deleteConversation(id: string): Promise<void> {
	await write(() => fetchAPI('DELETE', 'ai/conversations/:id', {}, id));
	sync?.remove(id);
	forgetConversation(id);
}
