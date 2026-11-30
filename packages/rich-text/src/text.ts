import type { RichTextNode } from './document.js';

export interface PlainTextOptions {
	/** Text for custom inline nodes, by node type. */
	nodes?: Record<string, (node: RichTextNode) => string>;
	/** Inserted between block nodes. */
	blockSeparator?: string;
}

const inlineTypes = new Set(['text', 'hardBreak']);

export function toPlainText(node: RichTextNode, options: PlainTextOptions = {}): string {
	const { nodes = {}, blockSeparator = '\n' } = options;

	function isInline(current: RichTextNode): boolean {
		return inlineTypes.has(current.type) || current.type in nodes;
	}

	function render(current: RichTextNode): string {
		if (current.type == 'text') return current.text ?? '';
		if (current.type == 'hardBreak') return '\n';
		if (current.type in nodes) return nodes[current.type](current);

		const children = current.content ?? [];
		const separator = children.every(isInline) ? '' : blockSeparator;
		return children.map(render).join(separator);
	}

	return render(node);
}
