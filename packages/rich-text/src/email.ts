import type { RichTextMark, RichTextNode } from './document.js';

export interface EmailOptions {
	/** Output for custom inline nodes, by node type. */
	nodes?: Record<string, (node: RichTextNode) => string>;
}

function escapeHTML(text: string): string {
	return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function linkTarget(mark: RichTextMark): string | null {
	const href = typeof mark.attrs?.href == 'string' ? mark.attrs.href : '';
	return /^(?:https?|mailto|tel):/i.test(href) ? href : null;
}

/** An attribute that holds a whole number above 1, like a column span */
function count(node: RichTextNode, attribute: string): number {
	const value = Number(node.attrs?.[attribute]);
	return Number.isInteger(value) && value > 1 && value <= 1000 ? value : 1;
}

function headingLevel(node: RichTextNode): number {
	return Math.min(Math.max(count(node, 'level'), 1), 6);
}

const styles = {
	block: 'margin: 0 0 0.75em',
	blockquote: 'margin: 0 0 0.75em; padding-left: 1em; border-left: 3px solid #ccc',
	code: 'font-family: monospace; background-color: #8882; border-radius: 3px; padding: 0.1em 0.3em',
	pre: 'margin: 0 0 0.75em; padding: 0.75em 1em; font-family: monospace; background-color: #8882; border-radius: 6px; white-space: pre-wrap',
	table: 'margin: 0 0 0.75em; border-collapse: collapse',
	cell: 'padding: 0.25em 0.5em; border: 1px solid #ccc; vertical-align: top; text-align: left',
};

function markHTML(html: string, mark: RichTextMark): string {
	switch (mark.type) {
		case 'bold':
			return `<strong>${html}</strong>`;
		case 'italic':
			return `<em>${html}</em>`;
		case 'underline':
			return `<u>${html}</u>`;
		case 'strike':
			return `<s>${html}</s>`;
		case 'code':
			return `<code style="${styles.code}">${html}</code>`;
		case 'link': {
			const href = linkTarget(mark);
			return href ? `<a href="${escapeHTML(href)}">${html}</a>` : html;
		}
		default:
			return html;
	}
}

/** Write a document as HTML that mail clients can show, which only has inline styles. */
export function toEmailHTML(document: RichTextNode, options: EmailOptions = {}): string {
	const { nodes = {} } = options;

	function children(node: RichTextNode): string {
		return (node.content ?? []).map(render).join('');
	}

	/** A leading paragraph is written without its element, which would add space around it */
	function compactChildren(node: RichTextNode): string {
		const [first, ...rest] = node.content ?? [];
		return first?.type == 'paragraph' ? children(first) + rest.map(render).join('') : children(node);
	}

	function render(node: RichTextNode): string {
		if (Object.hasOwn(nodes, node.type)) return (node.marks ?? []).reduce(markHTML, nodes[node.type](node));

		switch (node.type) {
			case 'text':
				return (node.marks ?? []).reduce(markHTML, escapeHTML(node.text ?? ''));
			case 'hardBreak':
				return '<br>';
			case 'paragraph':
				return `<p style="${styles.block}">${children(node) || '<br>'}</p>`;
			case 'heading': {
				const level = headingLevel(node);
				return `<h${level} style="${styles.block}">${children(node)}</h${level}>`;
			}
			case 'blockquote':
				return `<blockquote style="${styles.blockquote}">${children(node)}</blockquote>`;
			case 'codeBlock':
				return `<pre style="${styles.pre}">${children(node)}</pre>`;
			case 'horizontalRule':
				return '<hr>';
			case 'bulletList':
				return `<ul style="${styles.block}">${children(node)}</ul>`;
			case 'orderedList':
				return `<ol start="${count(node, 'start')}" style="${styles.block}">${children(node)}</ol>`;
			case 'listItem':
				return `<li>${compactChildren(node)}</li>`;
			case 'table':
				return `<table style="${styles.table}">${children(node)}</table>`;
			case 'tableRow':
				return `<tr>${children(node)}</tr>`;
			case 'tableHeader':
			case 'tableCell': {
				const tag = node.type == 'tableHeader' ? 'th' : 'td';
				const spans = `colspan="${count(node, 'colspan')}" rowspan="${count(node, 'rowspan')}"`;
				return `<${tag} ${spans} style="${styles.cell}">${compactChildren(node)}</${tag}>`;
			}
			default:
				return children(node);
		}
	}

	return render(document);
}

/** Write a document as the plain text version of an email, which keeps the structure of lists and quotes. */
export function toEmailText(document: RichTextNode, options: EmailOptions = {}): string {
	const { nodes = {} } = options;

	function prefixed(text: string, first: string, rest: string): string {
		return text
			.split('\n')
			.map((line, index) => (index ? rest : first) + line)
			.join('\n');
	}

	function blocks(node: RichTextNode, separator: string): string {
		return (node.content ?? []).map(render).join(separator);
	}

	function render(node: RichTextNode): string {
		if (Object.hasOwn(nodes, node.type)) return nodes[node.type](node);

		switch (node.type) {
			case 'text': {
				const text = node.text ?? '';
				const link = node.marks?.find(mark => mark.type == 'link');
				const href = link && linkTarget(link);
				const address = href?.replace(/^mailto:/i, '');
				return address && address != text && address != text + '/' ? `${text} <${address}>` : text;
			}
			case 'hardBreak':
				return '\n';
			case 'doc':
				return blocks(node, '\n\n');
			case 'blockquote':
				return prefixed(blocks(node, '\n\n'), '> ', '> ');
			case 'horizontalRule':
				return '-'.repeat(20);
			case 'bulletList':
				return (node.content ?? []).map(item => prefixed(blocks(item, '\n'), '- ', '  ')).join('\n');
			case 'orderedList': {
				const start = count(node, 'start');
				return (node.content ?? [])
					.map((item, index) => {
						const marker = `${start + index}. `;
						return prefixed(blocks(item, '\n'), marker, ' '.repeat(marker.length));
					})
					.join('\n');
			}
			case 'table':
				return blocks(node, '\n');
			case 'tableRow':
				return blocks(node, '\t');
			case 'tableHeader':
			case 'tableCell':
				return blocks(node, ' ').replaceAll('\n', ' ');
			default:
				return blocks(node, '');
		}
	}

	return render(document);
}
