/* eslint-disable @typescript-eslint/no-base-to-string */
import { Lexer, type Token, type Tokens } from 'marked';
import type { RichTextDocument, RichTextMark, RichTextNode } from './document.js';

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };

function decodeEntities(text: string): string {
	return text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (entity, name: string) => {
		if (name[0] != '#') return entities[name.toLowerCase()] ?? entity;
		const code = name[1].toLowerCase() == 'x' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
		return Number.isNaN(code) ? entity : String.fromCodePoint(code);
	});
}

/** Text nodes for `text`, where line breaks become hard breaks */
function textNodes(text: string, marks: RichTextMark[]): RichTextNode[] {
	return text
		.split('\n')
		.flatMap((line, index): RichTextNode[] => [
			...(index ? [{ type: 'hardBreak' }] : []),
			...(line ? [{ type: 'text', text: line, ...(marks.length && { marks }) }] : []),
		]);
}

function inlineTokens(tokens: Token[], marks: RichTextMark[] = []): RichTextNode[] {
	return tokens.flatMap((token): RichTextNode[] => {
		switch (token.type) {
			case 'text':
				return 'tokens' in token && token.tokens ? inlineTokens(token.tokens, marks) : textNodes(decodeEntities(token.text), marks);
			case 'escape':
				return textNodes(token.text, marks);
			case 'strong':
				return inlineTokens((token as Tokens.Strong).tokens, [...marks, { type: 'bold' }]);
			case 'em':
				return inlineTokens((token as Tokens.Em).tokens, [...marks, { type: 'italic' }]);
			case 'del':
				return inlineTokens((token as Tokens.Del).tokens, [...marks, { type: 'strike' }]);
			case 'codespan':
				return textNodes(token.text, [...marks, { type: 'code' }]);
			case 'link':
				return inlineTokens((token as Tokens.Link).tokens, [
					...marks,
					{ type: 'link', attrs: { href: (token as Tokens.Link).href } },
				]);
			case 'image':
				return textNodes((token as Tokens.Image).text, marks);
			case 'br':
				return [{ type: 'hardBreak' }];
			default:
				return textNodes(token.raw, marks);
		}
	});
}

/** Inline nodes for tokens, with neighbouring text that has the same marks joined */
function inline(tokens: Token[]): RichTextNode[] {
	const result: RichTextNode[] = [];
	for (const node of inlineTokens(tokens)) {
		const last = result.at(-1);
		if (node.type != 'text' || last?.type != 'text' || JSON.stringify(last.marks) != JSON.stringify(node.marks)) {
			result.push(node);
			continue;
		}
		result[result.length - 1] = { ...last, text: (last.text ?? '') + (node.text ?? '') };
	}
	return result;
}

function paragraph(tokens: Token[]): RichTextNode {
	const content = inline(tokens);
	return content.length ? { type: 'paragraph', content } : { type: 'paragraph' };
}

function listItem(item: Tokens.ListItem, task: boolean): RichTextNode {
	const content = blocks(item.tokens.filter(token => token.type != 'checkbox'));
	return {
		type: task ? 'taskItem' : 'listItem',
		...(task && { attrs: { checked: !!item.checked } }),
		content: content.length ? content : [{ type: 'paragraph' }],
	};
}

function tableCell(cell: Tokens.TableCell, header: boolean): RichTextNode {
	return { type: header ? 'tableHeader' : 'tableCell', content: [paragraph(cell.tokens)] };
}

function block(token: Token): RichTextNode[] {
	switch (token.type) {
		case 'space':
			return [];
		case 'paragraph':
			return [paragraph((token as Tokens.Paragraph).tokens)];
		case 'text':
			return [paragraph('tokens' in token && token.tokens ? token.tokens : [token])];
		case 'heading':
			return [
				{ type: 'heading', attrs: { level: (token as Tokens.Heading).depth }, content: inline((token as Tokens.Heading).tokens) },
			];
		case 'code':
			return [
				{
					type: 'codeBlock',
					attrs: { language: (token as Tokens.Code).lang || null },
					...(token.text && { content: [{ type: 'text', text: token.text }] }),
				},
			];
		case 'blockquote':
			return [{ type: 'blockquote', content: blocks((token as Tokens.Blockquote).tokens) }];
		case 'hr':
			return [{ type: 'horizontalRule' }];
		case 'list': {
			const list = token as Tokens.List;
			const task = list.items.some(item => item.task);
			return [
				{
					type: task ? 'taskList' : list.ordered ? 'orderedList' : 'bulletList',
					...(list.ordered && !task && { attrs: { start: Number(list.start) || 1 } }),
					content: list.items.map(item => listItem(item, task)),
				},
			];
		}
		case 'table': {
			const table = token as Tokens.Table;
			return [
				{
					type: 'table',
					content: [
						{ type: 'tableRow', content: table.header.map(cell => tableCell(cell, true)) },
						...table.rows.map(row => ({ type: 'tableRow', content: row.map(cell => tableCell(cell, false)) })),
					],
				},
			];
		}
		default:
			return token.raw.trim() ? [paragraph([{ type: 'text', raw: token.raw, text: token.raw }])] : [];
	}
}

function blocks(tokens: Token[]): RichTextNode[] {
	return tokens.flatMap(block);
}

/**
 * Parse Markdown (with GitHub's extensions) into a document.
 * Line breaks within a paragraph become hard breaks, and HTML is kept as text.
 */
export function fromMarkdown(markdown: string): RichTextDocument {
	const content = blocks(new Lexer({ gfm: true }).lex(markdown));
	return { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] };
}

export interface MarkdownOptions {
	/** Markdown for custom inline nodes, by node type. */
	nodes?: Record<string, (node: RichTextNode) => string>;
}

/** Escape text so it reads back unchanged, including block syntax when it starts a line */
function escapeText(text: string, lineStart: boolean): string {
	const escaped = text.replace(/[\\`*_[\]<>|~]/g, '\\$&').replace(/&(?=#x?[0-9a-f]+;|\w+;)/gi, '\\&');
	if (!lineStart) return escaped;
	return escaped.replace(/^(\d+)([.)])(?=\s|$)/, '$1\\$2').replace(/^([#+-](?=\s|$)|[=-](?=[\s=-]*$))/, '\\$1');
}

/** Marks in the order their Markdown is opened, so code is always innermost */
const markOrder = ['link', 'bold', 'italic', 'strike', 'code'];

function sameMark(a: RichTextMark, b: RichTextMark): boolean {
	return a.type == b.type && a.attrs?.href === b.attrs?.href;
}

function openMark(mark: RichTextMark): string {
	switch (mark.type) {
		case 'link':
			return '[';
		case 'bold':
			return '**';
		case 'italic':
			return '*';
		case 'strike':
			return '~~';
		case 'code':
			return '`';
		default:
			return '';
	}
}

function closeMark(mark: RichTextMark): string {
	if (mark.type == 'link') return `](${String(mark.attrs?.href ?? '')})`;
	return openMark(mark);
}

function indent(text: string, prefix: string): string {
	return text
		.split('\n')
		.map((line, index) => (index ? ' '.repeat(prefix.length) : prefix) + line)
		.join('\n');
}

/**
 * Write a document as Markdown, e.g. to give its text to a language model.
 * Formatting Markdown has no syntax for, like table cell spans, is left out.
 */
export function toMarkdown(node: RichTextNode, options: MarkdownOptions = {}): string {
	const { nodes = {} } = options;

	/** Opens and closes marks only where they change, keeping spaces outside of them */
	function inlineContent(current: RichTextNode, startsLine: boolean = true): string {
		let result = '',
			trailing = '',
			lineStart = startsLine;
		const active: RichTextMark[] = [];

		const open = (marks: RichTextMark[]) => {
			const opening = marks.filter(mark => !active.some(current => sameMark(current, mark)));
			opening.sort((a, b) => markOrder.indexOf(a.type) - markOrder.indexOf(b.type));
			for (const mark of opening) {
				result += openMark(mark);
				active.push(mark);
			}
		};

		const closeTo = (length: number) => {
			while (active.length > length) result += closeMark(active.pop()!);
			result += trailing;
			trailing = '';
		};

		for (const child of current.content ?? []) {
			const marked = child.type == 'text' || child.type in nodes;
			const marks = marked ? (child.marks ?? []).filter(mark => markOrder.includes(mark.type)) : [];
			let kept = 0;
			while (kept < active.length && marks.some(mark => sameMark(mark, active[kept]))) kept++;
			closeTo(kept);

			if (child.type in nodes) {
				open(marks);
				result += nodes[child.type](child);
				lineStart = false;
				continue;
			}

			if (child.type != 'text') {
				result += child.type == 'hardBreak' ? '\\\n' : inlineContent(child, false);
				lineStart = child.type == 'hardBreak';
				continue;
			}

			const code = marks.some(mark => mark.type == 'code');
			const [, leading, body, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(child.text ?? '')!;
			result += leading;
			open(marks);
			result += code ? body.replaceAll('`', 'ˋ') : escapeText(body, lineStart);
			trailing = after;
			lineStart = false;
		}

		closeTo(0);
		return result;
	}

	function children(current: RichTextNode, separator: string): string {
		return (current.content ?? []).map(render).join(separator);
	}

	function list(current: RichTextNode, marker: (index: number, item: RichTextNode) => string): string {
		return (current.content ?? []).map((item, index) => indent(children(item, '\n'), marker(index, item))).join('\n');
	}

	function cells(row: RichTextNode): string {
		return '| ' + (row.content ?? []).map(cell => children(cell, ' ').replaceAll('\n', ' ')).join(' | ') + ' |';
	}

	function render(current: RichTextNode): string {
		switch (current.type) {
			case 'doc':
				return children(current, '\n\n');
			case 'paragraph':
				return inlineContent(current);
			case 'heading':
				return (
					'#'.repeat(Number(current.attrs?.level) || 1) + ' ' + inlineContent(current, false).replace(/(^|\s)#(#*)$/, '$1\\#$2')
				);
			case 'blockquote':
				return children(current, '\n\n')
					.split('\n')
					.map(line => '> ' + line)
					.join('\n');
			case 'codeBlock':
				return (
					'```' +
					String(current.attrs?.language ?? '') +
					'\n' +
					(current.content ?? []).map(child => child.text ?? '').join('') +
					'\n```'
				);
			case 'horizontalRule':
				return '---';
			case 'bulletList':
				return list(current, () => '- ');
			case 'orderedList': {
				const start = Number(current.attrs?.start) || 1;
				return list(current, index => `${start + index}. `);
			}
			case 'taskList':
				return list(current, (_, item) => (item.attrs?.checked ? '- [x] ' : '- [ ] '));
			case 'table': {
				const [header, ...rows] = current.content ?? [];
				if (!header) return '';
				const columns = header.content?.length ?? 0;
				return [cells(header), '|' + ' --- |'.repeat(columns), ...rows.map(cells)].join('\n');
			}
			default:
				return current.content?.every(child => child.type == 'text' || child.type == 'hardBreak' || child.type in nodes)
					? inlineContent(current)
					: children(current, '\n\n');
		}
	}

	return render(node);
}
