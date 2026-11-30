import type { RichTextNode } from './document.js';

/**
 * Visit every node depth-first, parents before children.
 * Returning `false` from `visit` skips that node's children.
 */
export function walk(node: RichTextNode, visit: (node: RichTextNode, parent: RichTextNode | null) => void | false): void {
	function visitNode(current: RichTextNode, parent: RichTextNode | null): void {
		if (visit(current, parent) === false) return;
		for (const child of current.content ?? []) visitNode(child, current);
	}
	visitNode(node, null);
}

/** Every node of the given type, depth-first. */
export function* findNodes(node: RichTextNode, type: string): Generator<RichTextNode> {
	if (node.type == type) yield node;
	for (const child of node.content ?? []) yield* findNodes(child, type);
}

/**
 * Transform every descendant of `root` bottom-up, returning a new tree.
 * `transform` receives each node with its children already transformed.
 * It can return a replacement node, several nodes to splice in, or `null` to remove the node.
 */
export function mapNodes<T extends RichTextNode>(root: T, transform: (node: RichTextNode) => RichTextNode | RichTextNode[] | null): T {
	function mapChildren<N extends RichTextNode>(node: N): N {
		if (!node.content) return node;
		const content = node.content.flatMap(child => transform(mapChildren(child)) ?? []);
		return { ...node, content };
	}
	return mapChildren(root);
}
