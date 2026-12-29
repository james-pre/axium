import { fetchAPI, NetworkError } from '@axium/client/requests';
import type { SyncStore } from '@axium/client/sync';
import * as ai from '../common.js';
import type { Approved } from './approvals.js';
import { onConversationChange, watchConversation } from './live.js';
import { isUnsent, sendLater, unsentMessages, updateConversation } from './sync.js';

/** What a chat shows and sends. It is changed in place, so user interfaces can pass reactive state. */
export interface ChatState {
	messages: ai.Message[];
	/** The model's ID, or an empty string for the default model */
	model: string;
	reasoning: string;
	/** Whether a temporary conversation leaves out the user's data */
	anonymous: boolean;
	/** Choices for calls awaiting approval, before they are sent */
	decisions: ai.Decisions;
	/** Tools and tool groups the user allowed for the rest of the conversation */
	allowedTools: string[];
	grants: ai.Grants;
	/** Whether the conversation is left out of periodic memory updates */
	tainted: boolean;
	/** IDs of messages the server doesn't have yet */
	unsent: string[];
}

type SavedState = Partial<Pick<ai.Conversation, 'model' | 'reasoning' | 'allowedTools' | 'grants' | 'tainted'>>;

/** The state to show a conversation with */
export function chatState(
	conversation: SavedState & { messages: ai.Message[] },
	{ models, roles }: Pick<ai.Models, 'models' | 'roles'>
): ChatState {
	return {
		messages: conversation.messages,
		model: conversation.model ?? ai.resolveRole(models, roles, 'chat')?.id ?? '',
		reasoning: conversation.reasoning ?? 'default',
		anonymous: false,
		decisions: {},
		allowedTools: conversation.allowedTools ?? [],
		grants: conversation.grants ?? {},
		tainted: conversation.tainted ?? false,
		unsent: [],
	};
}

export type SendOptions = Partial<Omit<ai.MessageInit, 'content' | 'id'>>;

export interface ChatOptions {
	/** Nothing is saved: the messages only exist in the state, and the server forgets each response once it is sent */
	temporary?: boolean;
	/** The sync store with the conversation, which keeps messages written offline until they can be sent */
	sync?: SyncStore;
	/** Shows an error for something the user didn't wait for */
	onerror(this: void, error: unknown): void;
	/** Wraps changes that add or lengthen messages, such as to keep the end in view */
	change?(this: void, apply: () => void): void;
	/** Wraps adding the first message of a temporary conversation */
	begin?(this: void, apply: () => void): Promise<void>;
	/** Runs with the ID of each message sent by voice, before it is added */
	onspoken?(this: void, messageId: string): void;
}

export function isGenerating(messages: ai.Message[]): boolean {
	return messages.some(message => message.status == 'pending');
}

/** Tool calls waiting for the user to approve them */
export function awaitingApproval(messages: ai.Message[]): ai.Message[] {
	return messages.filter(message => message.status == 'awaiting');
}

/** Tool messages, by the ID of the call they answer */
export function toolResults(messages: ai.Message[]): Map<string, ai.Message> {
	return new Map(messages.filter(message => message.toolCallId).map(message => [message.toolCallId!, message]));
}

export function isFailedSummary(message: ai.Message): boolean {
	return message.role == 'summary' && message.status != 'done' && message.status != 'pending';
}

/** Whether there is anything the latest summary doesn't cover */
export function isCompactable(messages: ai.Message[]): boolean {
	if (isGenerating(messages) || awaitingApproval(messages).length) return false;
	const latest = messages.findLast(message => !isFailedSummary(message));
	return !!latest && latest.role != 'summary';
}

/** The last line of a message's reasoning, without Markdown formatting */
export function latestReasoning(reasoning: string | null): string | undefined {
	return reasoning
		?.split('\n')
		.map(line => line.replace(/[*_#`]/g, '').trim())
		.findLast(Boolean);
}

/** Tokens a summary freed, if any */
export function tokensFreed({ compaction }: Pick<ai.Message, 'compaction'>): number | undefined {
	const { before, after } = compaction ?? {};
	return before !== undefined && after !== undefined && before > after ? before - after : undefined;
}

/** Keeps a conversation's state up to date, and changes it for the user */
export class Chat {
	/** Deltas received during a reload, applied once it finishes */
	protected buffered: ai.Delta[] | null = null;

	constructor(
		readonly id: string,
		readonly state: ChatState,
		readonly options: ChatOptions
	) {}

	/**
	 * Receives live updates.
	 * @returns a function that stops receiving them
	 */
	watch(): () => void {
		const stopMessages = watchConversation(this.id, {
			message: message => this.upsert(message),
			delta: delta => this.applyDelta(delta),
			remove: ids => this.remove(ids),
			reconnect: () => void this.attempt(() => this.load()),
		});

		const stopConversation = onConversationChange(updated => {
			if (updated.id != this.id) return;
			this.state.allowedTools = updated.allowedTools;
			this.state.grants = updated.grants;
			this.state.tainted = updated.tainted;
		});

		this.showUnsent();
		const stopSync = this.options.sync?.onChange(() => this.showUnsent());

		return () => {
			stopSync?.();
			stopMessages();
			stopConversation();
		};
	}

	/** Shows the messages the server doesn't have yet, getting the others again once it has them. */
	protected showUnsent(): void {
		const { state, options } = this;
		if (!options.sync || options.temporary) return;

		const messages = unsentMessages(options.sync, this.id);
		const ids = messages.map(message => message.id);
		if (ids.join() == state.unsent.join()) return;

		const isDone = state.unsent.some(id => !ids.includes(id));
		state.unsent = ids;
		for (const message of messages) this.add(message);
		if (isDone) void this.attempt(() => this.load());
	}

	protected change(apply: () => void): void {
		if (this.options.change) this.options.change(apply);
		else apply();
	}

	/** Runs an action whose failure is shown to the user. */
	protected async attempt(action: () => Promise<unknown>): Promise<void> {
		try {
			await action();
		} catch (error) {
			this.options.onerror(error);
		}
	}

	upsert(message: ai.Message): void {
		this.change(() => {
			const { messages } = this.state;
			const index = messages.findIndex(existing => existing.id == message.id);
			if (index == -1) messages.push(message);
			else messages[index] = message;
		});
	}

	/** Adds `message` unless a live update already did, which would carry newer text */
	protected add(message: ai.Message | undefined): void {
		if (message && !this.state.messages.some(existing => existing.id == message.id)) this.upsert(message);
	}

	protected remove(ids: string[]): void {
		this.state.messages = this.state.messages.filter(message => !ids.includes(message.id));
	}

	/**
	 * Gets a saved conversation from the server.
	 * @throws when that fails
	 */
	async load(): Promise<void> {
		const { sync, temporary } = this.options;
		if (this.buffered || temporary || (sync && isUnsent(sync, this.id))) return;
		const buffered: ai.Delta[] = (this.buffered = []);
		try {
			const { messages, allowedTools, grants, tainted } = await fetchAPI('GET', 'ai/conversations/:id', {}, this.id);
			const unsent = sync ? unsentMessages(sync, this.id).filter(({ id }) => !messages.some(message => message.id == id)) : [];
			this.change(() => Object.assign(this.state, { messages: [...messages, ...unsent], allowedTools, grants, tainted }));
		} finally {
			this.buffered = null;
		}
		for (const delta of buffered) this.applyDelta(delta);
	}

	/**
	 * Loads the messages again when text is missing, e.g. after opening a conversation mid-response.
	 * Temporary conversations wait for the finished message instead.
	 */
	protected applyDelta(delta: ai.Delta): void {
		if (this.buffered) {
			this.buffered.push(delta);
			return;
		}

		const message = this.state.messages.find(message => message.id == delta.messageId);
		const current = message?.[delta.field] ?? '';
		if (!message || delta.position > current.length) return void this.attempt(() => this.load());

		this.change(() => (message[delta.field] = current.slice(0, delta.position) + delta.text));
	}

	/** The history a temporary conversation sends with each request, which the server filters as it would a saved one */
	protected history(): ai.TemporaryMessage[] {
		return this.state.messages
			.filter(message => message.status != 'pending' && !isFailedSummary(message))
			.map(({ id, role, content, toolCalls, toolCallId, status, voice, attachments, usage, compaction, grantRequest, created }) => ({
				id,
				role,
				content,
				toolCalls,
				toolCallId,
				status,
				voice,
				attachments,
				usage,
				compaction,
				grantRequest,
				created,
			}));
	}

	async context(query: ai.ContextQuery): Promise<ai.ContextUsage> {
		if (!this.options.temporary) return await fetchAPI('GET', 'ai/conversations/:id/context', query, this.id);
		const { model, reasoning, anonymous } = this.state;
		const init = { model: model || null, reasoning, anonymous, messages: this.history(), ...query };
		return await fetchAPI('POST', 'ai/temporary/:id/context', init, this.id);
	}

	protected async respondTemporary(decisions?: ai.Decisions, compact?: ai.CompactInit): Promise<void> {
		const { model, reasoning, anonymous, allowedTools, grants } = this.state;
		const init = {
			model: model || null,
			reasoning,
			anonymous,
			messages: this.history(),
			decisions,
			allowedTools,
			grants,
			compact,
		};
		this.add(await fetchAPI('PUT', 'ai/temporary/:id', init, this.id));
	}

	/** Shows `messages` and has a temporary conversation respond to them, undoing the change if that fails */
	protected async restartTemporary(messages: ai.Message[]): Promise<void> {
		const previous = this.state.messages;
		this.state.messages = messages;
		try {
			await this.respondTemporary();
		} catch (error) {
			this.state.messages = previous;
			throw error;
		}
	}

	protected async act(action: ai.ConversationAction): Promise<ai.Message | undefined> {
		return (await fetchAPI('POST', 'ai/conversations/:id', action, this.id)).message;
	}

	/** Summarizes the conversation, so the model only sees the summary and what comes after it */
	async compact(focus?: string): Promise<void> {
		const instructions = focus || undefined;
		await this.attempt(async () => {
			if (this.options.temporary) {
				this.state.messages = this.state.messages.filter(message => !isFailedSummary(message));
				await this.respondTemporary(undefined, { instructions });
			} else this.add(await this.act({ action: 'compact', instructions }));
		});
	}

	/** Records a choice for a call awaiting approval, and continues the response once every awaiting call has one */
	async decide(call: ai.ToolCall, decision: ai.Decision, { key, grant }: Approved): Promise<void> {
		const { state } = this;
		const { temporary } = this.options;
		state.decisions[call.id] = grant ? { decision, grant } : decision;
		if (temporary && decision == 'chat' && !state.allowedTools.includes(key)) state.allowedTools.push(key);
		if (temporary && grant && (decision == 'chat' || decision == 'always')) state.grants[key] = grant;
		if (!awaitingApproval(state.messages).every(message => message.toolCallId && message.toolCallId in state.decisions)) return;

		const decisions = { ...state.decisions };
		await this.attempt(async () => {
			if (temporary) await this.respondTemporary(decisions);
			else this.add(await this.act({ action: 'decide', decisions }));
			state.decisions = {};
		});
	}

	protected async sendTemporary(content: string, { voice = false, attachments, role = 'user' }: SendOptions): Promise<void> {
		const { state } = this;
		const message: ai.Message = {
			id: crypto.randomUUID(),
			conversationId: this.id,
			created: new Date(),
			role,
			content: content.trim(),
			reasoning: null,
			toolCalls: null,
			toolCallId: null,
			status: 'done',
			error: null,
			usage: null,
			voice,
			attachments: attachments ?? null,
			compaction: null,
			grantRequest: null,
		};
		if (voice) this.options.onspoken?.(message.id);
		if (state.messages.length || !this.options.begin) this.upsert(message);
		else await this.options.begin(() => this.upsert(message));
		if (role == 'system') return;

		try {
			await this.respondTemporary();
		} catch (error) {
			this.remove([message.id]);
			throw error;
		}
	}

	/** Sends a message to a saved conversation, or keeps it until there is a connection. */
	protected async sendSaved(content: string, options: SendOptions): Promise<void> {
		const { sync, onspoken } = this.options;
		const id = crypto.randomUUID();
		const canWait = sync && !options.voice && !options.attachments?.length && (options.role ?? 'user') == 'user';
		if (canWait && (sync.pendingCount || sync.status == 'offline')) return await sendLater(sync, this.id, id, content);

		try {
			for (const message of await fetchAPI('PUT', 'ai/conversations/:id', { id, content, ...options }, this.id)) {
				if (message.role == 'user' && options.voice) onspoken?.(message.id);
				this.upsert(message);
			}
		} catch (error) {
			if (!canWait || !(error instanceof NetworkError)) throw error;
			await sendLater(sync, this.id, id, content);
		}
	}

	/** @throws when the message can't be sent, after showing why */
	async send(content: string, options: SendOptions = {}): Promise<void> {
		try {
			if (this.options.temporary) return await this.sendTemporary(content, options);
			await this.sendSaved(content, options);
		} catch (error) {
			this.options.onerror(error);
			throw error;
		}
	}

	/** Responds to the last user message again, replacing the last response */
	async retry(): Promise<void> {
		const { messages } = this.state;
		await this.attempt(async () => {
			if (!this.options.temporary) return this.add(await this.act({ action: 'retry' }));
			await this.restartTemporary(messages.slice(0, messages.findLastIndex(message => message.role == 'user') + 1));
		});
	}

	/**
	 * Replaces the content of a message. For the user's own, also responds again, dropping the messages after it.
	 * @throws when the message can't be edited, after showing why
	 */
	async edit(id: string, content: string): Promise<void> {
		const { messages } = this.state;
		const index = messages.findIndex(message => message.id == id);
		const later = messages.slice(index + 1).map(message => message.id);
		const isReminder = messages[index].role == 'system';
		const trimmed = content.trim();

		try {
			if (this.options.temporary && !isReminder) {
				await this.restartTemporary([...messages.slice(0, index), { ...messages[index], content: trimmed }]);
				return;
			}

			const message = this.options.temporary ? undefined : await this.act({ action: 'edit', message: id, content });
			const edited = this.state.messages.find(message => message.id == id);
			if (edited) edited.content = trimmed;
			if (isReminder) return;
			this.remove(later);
			this.add(message);
		} catch (error) {
			this.options.onerror(error);
			throw error;
		}
	}

	/** Stops the response being generated */
	stop(): void {
		const action = { action: 'cancel' } as const;
		void this.attempt(() => (this.options.temporary ? fetchAPI('POST', 'ai/temporary/:id', action, this.id) : this.act(action)));
	}

	protected save(changes: ai.ConversationInit): void {
		const { sync, temporary } = this.options;
		if (temporary) return;
		void this.attempt(() =>
			sync ? updateConversation(sync, this.id, changes) : fetchAPI('PATCH', 'ai/conversations/:id', changes, this.id)
		);
	}

	/** Saves which tools the user allowed for the rest of the conversation */
	savePermissions(): void {
		const { allowedTools, grants } = this.state;
		this.save({ allowedTools, grants });
	}

	/** Saves the chosen model and reasoning */
	saveOptions(): void {
		const { model, reasoning } = this.state;
		this.save({ model, reasoning });
	}

	/** Deletes a temporary conversation's sandbox once the user is done with it */
	end(): void {
		if (this.options.temporary) fetchAPI('POST', 'ai/temporary/:id', { action: 'end' }, this.id).catch(() => {});
	}
}
