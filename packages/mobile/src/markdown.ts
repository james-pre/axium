import { marked, type Token, type Tokens } from 'marked';

interface Placement {
	/** How many lists the block is in */
	depth: number;
	/** How many quotes the block is in */
	quotes: number;
	/** Shown before the block, for the first one of a list item */
	marker?: string;
	/** Whether the block follows the one before it closely, such as in a list */
	tight?: boolean;
}

/** The part of a message that one row shows */
export type Block = Placement & {
	/** What the block was made from, for telling whether it changed */
	raw: string;
} & (
		| { type: 'text'; tokens: Token[] }
		| { type: 'heading'; level: number; tokens: Token[] }
		| { type: 'code'; code: string; language: string }
		| { type: 'table'; table: Tokens.Table }
		| { type: 'image'; image: Tokens.Image }
		| { type: 'rule' }
	);

const bullets = ['•', '◦', '▪'];

function markerOf(list: Tokens.List, item: Tokens.ListItem, index: number, depth: number): string {
	if (item.task) return item.checked ? '☑' : '☐';
	if (list.ordered) return `${Number(list.start || 1) + index}.`;
	return bullets[Math.min(depth, bullets.length - 1)];
}

function listBlocks(list: Tokens.List, { depth, quotes }: Placement): Block[] {
	return list.items.flatMap((item, index) => {
		const inner = { depth: depth + 1, quotes, tight: true };
		const blocks = toBlocks(item.tokens, inner);
		if (!blocks.length || blocks[0].marker) blocks.unshift({ ...inner, type: 'text', raw: '', tokens: [] });
		blocks[0] = { ...blocks[0], marker: markerOf(list, item, index, depth), tight: index > 0 || depth > 0 };
		return blocks;
	});
}

/** The images of a paragraph that has nothing else */
function imagesOf(tokens: Token[]): Tokens.Image[] | null {
	const images = tokens.filter(token => token.type == 'image') as Tokens.Image[];
	const isOnlyImages = tokens.every(token => token.type == 'image' || token.type == 'br' || !token.raw.trim());
	return images.length && isOnlyImages ? images : null;
}

function toBlocks(tokens: Token[], place: Placement): Block[] {
	return tokens.flatMap((token): Block[] => {
		const { raw } = token;
		switch (token.type) {
			case 'space':
			case 'def':
			case 'checkbox':
				return [];
			case 'hr':
				return [{ ...place, type: 'rule', raw }];
			case 'heading':
				return [{ ...place, type: 'heading', raw, level: token.depth, tokens: token.tokens ?? [] }];
			case 'code':
				return [{ ...place, type: 'code', raw, code: token.text, language: token.lang?.split(/\s/)[0] ?? '' }];
			case 'table':
				return [{ ...place, type: 'table', raw, table: token as Tokens.Table }];
			case 'blockquote':
				return toBlocks(token.tokens ?? [], { ...place, quotes: place.quotes + 1 });
			case 'list':
				return listBlocks(token as Tokens.List, place);
			case 'paragraph':
				return (
					imagesOf(token.tokens ?? [])?.map(image => ({ ...place, type: 'image', raw: image.raw, image })) ?? [
						{ ...place, type: 'text', raw, tokens: token.tokens ?? [] },
					]
				);
			default:
				return [{ ...place, type: 'text', raw, tokens: 'tokens' in token && token.tokens ? token.tokens : [token] }];
		}
	});
}

interface Section {
	/** Where the section starts in the text */
	start: number;
	raw: string;
	blocks: Block[];
}

/** Finished sections at the end that more text could still change, such as a list that continues */
const unsettled = 2;

/** Splits Markdown into blocks as it grows, only parsing the end again */
export class MarkdownParser {
	protected source = '';
	protected sections: Section[] = [];

	/** @param isComplete Whether the text won't grow anymore, so that links defined at its end apply to all of it */
	update(source: string, isComplete: boolean): Block[] {
		const canContinue = !isComplete && source.startsWith(this.source);
		const kept = canContinue ? this.sections.slice(0, -unsettled) : [];
		const last = kept.at(-1);
		let start = last ? last.start + last.raw.length : 0;

		const definesLinks = isComplete && /^ {0,3}\[[^\]]+\]:/m.test(source);
		const previous = this.sections;
		this.source = source;
		this.sections = kept;

		for (const token of marked.lexer(source.slice(start))) {
			const existing = previous[this.sections.length];
			const isSame = !definesLinks && existing?.raw == token.raw;
			const blocks = isSame ? existing.blocks : toBlocks([token], { depth: 0, quotes: 0 });
			this.sections.push({ start, raw: token.raw, blocks });
			start += token.raw.length;
		}

		return this.sections.flatMap(section => section.blocks);
	}
}

export function parseMarkdown(source: string): Block[] {
	return new MarkdownParser().update(source, true);
}

/** The text of inline tokens, without formatting */
export function plainText(tokens: Token[]): string {
	return tokens.map(token => ('tokens' in token && token.tokens ? plainText(token.tokens) : 'text' in token ? token.text : '')).join('');
}
