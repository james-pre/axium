import type { Message, ToolCall } from '@axium/ai/common';
import { MarkdownParser, type Block } from '@axium/mobile/markdown';

export type RowKind = 'sent' | 'reasoning' | 'block' | 'thinking' | 'tool' | 'error' | 'actions' | 'summary';

/** A part of a conversation that scrolls as one item of the list */
export class Row {
	message = $state.raw() as Message;
	block = $state.raw<Block>();
	call = $state.raw<ToolCall>();
	/** Whether a summary replaced the message for the model */
	isReplaced = $state(false);
	/** Whether the response can be made again */
	isRetryable = $state(false);

	constructor(
		readonly key: string,
		readonly kind: RowKind,
		message: Message
	) {
		this.message = message;
	}
}

type RowPart = { kind: RowKind; block?: Block; call?: ToolCall };

/** Splits messages into rows, keeping the rows of parts that are still there */
export class RowBuilder {
	protected rows = new Map<string, Row>();
	protected parsers = new Map<string, MarkdownParser>();

	protected blocks({ id, content, status }: Message): Block[] {
		const parser = this.parsers.get(id) ?? new MarkdownParser();
		this.parsers.set(id, parser);
		return parser.update(content, status != 'pending');
	}

	protected partsOf(message: Message, isRetryable: boolean): RowPart[] {
		if (message.role == 'summary') return [{ kind: 'summary' }];
		if (message.role != 'assistant') return [{ kind: 'sent' }];

		const isPending = message.status == 'pending';
		const parts: RowPart[] = [];
		if (message.reasoning) parts.push({ kind: 'reasoning' });
		else if (isPending && !message.content) parts.push({ kind: 'thinking' });
		for (const block of message.content ? this.blocks(message) : []) parts.push({ kind: 'block', block });
		for (const call of message.toolCalls ?? []) parts.push({ kind: 'tool', call });
		if (message.status == 'error') parts.push({ kind: 'error' });
		if (!isPending && (message.content || isRetryable || message.status != 'done')) parts.push({ kind: 'actions' });
		return parts;
	}

	/** Updates the rows for messages without tool results, returning them in order. */
	build(messages: Message[]): Row[] {
		const summary = messages.findLastIndex(message => message.role == 'summary' && message.status == 'done');
		const lastReply = messages.findLastIndex(message => message.role != 'summary');
		const isGenerating = messages.some(message => message.status == 'pending');

		const rows = new Map<string, Row>();
		for (const [index, message] of messages.entries()) {
			const isRetryable = index == lastReply && message.role == 'assistant' && !isGenerating;

			for (const [position, { kind, block, call }] of this.partsOf(message, isRetryable).entries()) {
				const key = `${message.id}:${kind}:${call?.id ?? (block ? position : '')}`;
				const row = this.rows.get(key) ?? new Row(key, kind, message);
				row.message = message;
				row.block = block;
				row.call = call;
				row.isReplaced = index < summary;
				row.isRetryable = isRetryable;
				rows.set(key, row);
			}
		}

		this.rows = rows;
		return [...rows.values()];
	}
}
