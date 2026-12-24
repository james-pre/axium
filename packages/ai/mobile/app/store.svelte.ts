import { applyModelUpdates, onModelChange } from '@axium/ai/client/live';
import { deleteConversation } from '@axium/ai/client/sync';
import * as ai from '@axium/ai/common';
import * as preferences from '@axium/client/preferences';
import { fetchAPI } from '@axium/client/requests';
import type { SyncStore } from '@axium/client/sync';
import type { AccountInfo } from '@axium/mobile/account';
import { saveAccountResponses } from '@axium/mobile/savedResponses';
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

/** The sync store of the account that was opened */
export let sync: SyncStore;

let userId = '';

function render(): void {
	const conversations = sync.get('ai_conversations');
	store.conversations = conversations.sort((first, second) => +second.modified - +first.modified);
	store.ready = sync.ready;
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
	saveAccountResponses(account, endpoint => endpoint.startsWith('users/:id/ai/memor'));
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

export function findConversation(id: string): ai.Conversation | undefined {
	return store.conversations.find(conversation => conversation.id == id);
}

export async function removeConversation(id: string): Promise<void> {
	await deleteConversation(sync, id);
	forgetConversation(id);
}
