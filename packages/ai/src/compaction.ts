import type * as ai from './common.js';
import type { TurnRequest } from './loop.js';
import type { ChatMessage, ChatRequest, ChatStream } from './node/chat.js';

const summaryPrompt = `\
Summarize the conversation so far. Your summary will replace it, so the conversation can continue with only the summary.\
 Write it for yourself, not the user, and include:

1. The user's requests and goals, quoting their latest request in full
2. What was done and found: results, decisions, and the details that will matter later, such as names, numbers, file paths, URLs and IDs
3. Work in progress and what is left, with the next step if a task is unfinished
4. The user's preferences and corrections

Leave out greetings and anything settled that won't matter again. Don't call tools; reply with only the summary.`;

const continueNote = 'Continue from where the conversation left off, without asking the user to repeat anything.';

/** How the model sees a summary. `standalone` is when no user message follows it. */
export function summaryText(content: string, standalone: boolean): string {
	const text = `<summary>\nEarlier parts of this conversation were replaced with this summary to save space.\n\n${content}\n</summary>`;
	return standalone ? `${text}\n\n${continueNote}` : text;
}

/** Adds the request for a summary to the end of a conversation, joined to the last message when it is the user's */
function withInstruction(messages: ChatMessage[], instructions?: string): ChatMessage[] {
	const focus = instructions ? `\n\nFocus the summary on: ${instructions}` : '';
	const reminder = `<system-reminder>\n${summaryPrompt}${focus}\n</system-reminder>`;

	const last = messages.at(-1);
	if (last?.role != 'user') return [...messages, { role: 'user', content: reminder }];
	return [...messages.slice(0, -1), { ...last, content: `${last.content}\n${reminder}` }];
}

const omitted = (count: number) => `\n[${count} characters left out]\n`;

/**
 * Shortens the longest message contents to the same length, keeping their start and end,
 * so `characters` fewer remain. The system prompt and the request for a summary are kept.
 */
function shorten(messages: ChatMessage[], characters: number): ChatMessage[] {
	const lengths = messages.slice(1, -1).map(message => (typeof message.content == 'string' ? message.content.length : 0));
	const sorted = lengths.toSorted((a, b) => b - a);

	let cap = 0;
	for (let count = 1, removed = 0; count <= sorted.length; count++) {
		const next = sorted[count] ?? 0;
		removed += (sorted[count - 1] - next) * count;
		if (removed < characters) continue;
		cap = next + Math.ceil((removed - characters) / count);
		break;
	}

	return messages.map<ChatMessage>((message, index) => {
		if (!index || index == messages.length - 1 || typeof message.content != 'string' || message.content.length <= cap) return message;
		const head = Math.ceil((cap * 2) / 3);
		const tail = cap - head;
		const left = message.content.length - cap;
		return {
			...message,
			content: message.content.slice(0, head) + omitted(left) + message.content.slice(message.content.length - tail),
		};
	});
}

const contentLength = (messages: ChatMessage[]) =>
	messages.reduce((sum, message) => sum + (typeof message.content == 'string' ? message.content.length : 0), 0);

export interface SummarizeInit {
	/** The conversation's next request, which the summary request starts with so the model can reuse what it already processed */
	request: TurnRequest;
	/** What the summary should focus on */
	instructions?: string;
	/** Tokens the summary needs at least */
	room: number;
	/** The most tokens one request can hold, once the model is loaded */
	limit(): Promise<number | undefined>;
	count(request: TurnRequest): Promise<number>;
	complete(request: Omit<ChatRequest, 'model'>): ChatStream;
	signal: AbortSignal;
}

export interface Summary {
	content: string;
	usage: ai.Usage | null;
}

export function isContextExceeded(error: unknown): boolean {
	return error instanceof Error && error.name == 'ContextExceededError';
}

/**
 * Has the model summarize a conversation.
 * The conversation is only shortened when the summary request would leave less than `room` free.
 */
export async function summarize(init: SummarizeInit): Promise<Summary> {
	let request: TurnRequest = { ...init.request, messages: withInstruction(init.request.messages, init.instructions) };

	/** Shortens the request until the summary has room, once the model is loaded */
	async function fit(): Promise<void> {
		const limit = await init.limit().catch(() => undefined);
		if (!limit) return;

		for (let attempt = 0; attempt < 4; attempt++) {
			const used = await init.count(request).catch(() => undefined);
			if (used === undefined) return;

			const excess = used + init.room - limit;
			if (excess <= 0) return;

			const characters = contentLength(request.messages);
			const perToken = characters / used;
			request = { ...request, messages: shorten(request.messages, Math.ceil(excess * perToken * 1.2) + 100) };
			if (contentLength(request.messages) >= characters) break;
		}

		throw new Error('The conversation is too long to summarize');
	}

	async function run(): Promise<Summary> {
		const stream = init.complete({ ...request, signal: init.signal });
		let chunk = await stream.next();
		while (!chunk.done) chunk = await stream.next();
		const result = chunk.value;

		const content = result.content
			.trim()
			.replace(/^<summary>\s*|\s*<\/summary>$/g, '')
			.trim();
		if (!content) throw new Error(result.finishReason == 'length' ? 'The summary did not fit' : 'The model gave an empty summary');
		return { content, usage: result.usage };
	}

	await fit();

	try {
		return await run();
	} catch (error) {
		if (!isContextExceeded(error)) throw error;
		await fit();
		return await run();
	}
}
