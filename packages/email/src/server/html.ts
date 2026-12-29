import { Parser } from 'htmlparser2';

/** Longest HTML that is processed, in characters */
const maxLength = 5_000_000;

/** Elements nested deeper than this are left out, keeping their content */
const maxDepth = 200;

/** Everything after elements nested deeper than this is left out, since parsing them gets slower with depth */
const maxParsedDepth = 2000;

/** Longer style declarations and selectors are left out */
const maxStyleLength = 2000;

const allowedElements = new Set(
	(
		'a abbr address article aside b bdi bdo big blockquote br caption center cite code col colgroup dd del details dfn div dl dt em ' +
		'figcaption figure font footer h1 h2 h3 h4 h5 h6 header hr i img ins kbd li main mark nav ol p pre q rp rt ruby s samp section ' +
		'small span strike strong sub summary sup table tbody td tfoot th thead time tr tt u ul var wbr'
	).split(' ')
);

const voidElements = new Set(['br', 'col', 'hr', 'img', 'wbr']);

/** Elements removed along with everything inside them */
const removedElements = new Set(
	(
		'applet audio canvas datalist dialog embed frame frameset iframe math noembed noframes noscript object option plaintext script ' +
		'select svg template textarea title video xmp'
	).split(' ')
);

const allowedAttributes = new Set(
	(
		'abbr align alt bgcolor border cellpadding cellspacing class color colspan dir face headers height hspace id lang nowrap ' +
		'reversed role rowspan scope size span start summary title type valign value vspace width'
	).split(' ')
);

const allowedProperty = new RegExp(
	'^(?:' +
		[
			'align-(?:content|items|self)',
			'background(?:-color)?',
			'border(?:-(?:bottom|top|left|right|collapse|spacing|radius|color|style|width))*',
			'box-(?:shadow|sizing)',
			'caption-side|clear|color|direction|display|empty-cells|float|gap|justify-content|opacity|order|table-layout|visibility',
			'column-(?:count|gap)',
			'flex(?:-[a-z]+)?',
			'font(?:-[a-z]+)*',
			'(?:min-|max-)?(?:height|width)',
			'letter-spacing|line-height|vertical-align|unicode-bidi|white-space',
			'list-style(?:-(?:type|position))?',
			'(?:margin|padding)(?:-[a-z]+)?',
			'overflow(?:-[a-z]+)?',
			'text-(?:align|decoration|decoration-[a-z]+|indent|overflow|shadow|transform)',
			'word-(?:break|spacing|wrap)',
		].join('|') +
		')$'
);

const allowedFunctions = new Set(['calc', 'clamp', 'hsl', 'hsla', 'linear-gradient', 'max', 'min', 'radial-gradient', 'rgb', 'rgba']);

const allowedValue = /^[\w\s.,#%()'"+*/-]*$/;
const allowedSelector = /^[\w\s.,#>+~:*[\]="'()-]+$/;
const allowedMediaQuery = /^[\w\s.,:()/<=>-]+$/;

const imageData = /^data:image\/(?:png|jpe?g|gif|webp|bmp);base64,[a-z0-9+/=\s]+$/i;

function escapeText(text: string): string {
	return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function escapeAttribute(value: string): string {
	return escapeText(value).replaceAll('"', '&quot;');
}

function linkURL(value: string): string | null {
	const url = URL.parse(value.trim().startsWith('//') ? 'https:' + value.trim() : value);
	return url && ['http:', 'https:', 'mailto:', 'tel:'].includes(url.protocol) ? url.href : null;
}

function imageURL(value: string): string | null {
	const trimmed = value.trim();
	if (imageData.test(trimmed)) return trimmed.replaceAll(/\s/g, '');
	if (/^cid:/i.test(trimmed)) return 'cid:' + trimmed.slice(4);
	const url = linkURL(trimmed);
	return url?.startsWith('http') ? url : null;
}

function sanitizeURL(tag: string, attribute: string, value: string): string | null {
	if (tag == 'a' && attribute == 'href') return linkURL(value);
	if (tag == 'img' && attribute == 'src') return imageURL(value);
	return null;
}

function hasUnclosedQuote(value: string): boolean {
	return (value.split('"').length - 1) % 2 == 1 || (value.split("'").length - 1) % 2 == 1;
}

function removeComments(css: string): string {
	const [first, ...rest] = css.split('/*');
	return first + rest.map(part => (part.includes('*/') ? ' ' + part.slice(part.indexOf('*/') + 2) : '')).join('');
}

/** Declarations with allowed properties and values, which can't load anything */
function sanitizeDeclarations(css: string): string {
	const declarations: string[] = [];

	for (const declaration of removeComments(css).split(';')) {
		if (declaration.length > maxStyleLength) continue;
		const [, property, value, important] = /^\s*([\w-]+)\s*:\s*([\s\S]*?)\s*(!\s*important\s*)?$/i.exec(declaration) ?? [];
		if (!value || !allowedProperty.test(property.toLowerCase()) || !allowedValue.test(value) || hasUnclosedQuote(value)) continue;

		const functions = value.matchAll(/([\w-]+)\s*\(/g);
		if (functions.some(([, name]) => !allowedFunctions.has(name.toLowerCase()))) continue;

		declarations.push(`${property.toLowerCase()}: ${value}${important ? ' !important' : ''}`);
	}

	return declarations.join('; ');
}

/** The end of the block that starts at an opening brace */
function blockEnd(css: string, open: number): number {
	let depth = 0;
	for (let i = open; i < css.length; i++) {
		if (css[i] == '{') depth++;
		else if (css[i] == '}' && !--depth) return i;
	}
	return css.length;
}

/** Style rules and media queries, leaving out every other at-rule */
function sanitizeStyleSheet(css: string, nested: boolean = false): string {
	css = removeComments(css).replaceAll(/<!--|-->/g, ' ');

	const rules: string[] = [];
	let position = 0;

	while (position < css.length) {
		const open = css.indexOf('{', position);
		if (open == -1) break;
		const end = blockEnd(css, open);

		const prelude = css.slice(position, open).split(';').at(-1)!.trim();
		const block = css.slice(open + 1, end);
		position = end + 1;

		const media = /^@media\b(.*)$/is.exec(prelude)?.[1].trim();
		if (media !== undefined) {
			const inner = !nested && allowedMediaQuery.test(media) && sanitizeStyleSheet(block, true);
			if (inner) rules.push(`@media ${media} { ${inner} }`);
			continue;
		}

		const allowed = prelude.length <= maxStyleLength && allowedSelector.test(prelude);
		const declarations = allowed && !hasUnclosedQuote(prelude) && sanitizeDeclarations(block);
		if (declarations) rules.push(`${prelude} { ${declarations} }`);
	}

	return rules.join('\n');
}

/**
 * Rewrite untrusted HTML to only have allowed elements, attributes, URLs and styles.
 * Images inside the message keep their `cid:` URL, and remote images are kept.
 */
export function sanitizeHTML(html: string): string {
	let output = '';
	let styles = '';
	let style: string | null = null;
	let removedDepth = 0;
	let depth = 0;

	/** The tags written for elements that are still open, or `null` for ones left out */
	const open: (string | null)[] = [];

	const parser = new Parser({
		onopentag(name, attributes) {
			if (removedDepth || removedElements.has(name)) {
				removedDepth++;
				if (removedDepth > maxParsedDepth) parser.reset();
				return;
			}

			if (name == 'style') {
				style = '';
				return;
			}

			const tag = name == 'body' ? 'div' : name;
			if (!allowedElements.has(tag) || depth >= maxDepth) {
				open.push(null);
				if (open.length > maxParsedDepth) parser.reset();
				return;
			}

			output += '<' + tag;

			for (const [attribute, value] of Object.entries(attributes)) {
				const allowed =
					attribute == 'style'
						? sanitizeDeclarations(value)
						: allowedAttributes.has(attribute)
							? value
							: sanitizeURL(tag, attribute, value);
				if (allowed) output += ` ${attribute}="${escapeAttribute(allowed)}"`;
			}

			if (tag == 'a') output += ' target="_blank" rel="noopener noreferrer nofollow"';
			output += '>';

			if (voidElements.has(tag)) {
				open.push(null);
				return;
			}

			open.push(tag);
			depth++;
		},
		ontext(text) {
			if (removedDepth) return;
			if (style === null) output += escapeText(text);
			else style += text;
		},
		onclosetag(name) {
			if (removedDepth) {
				removedDepth--;
				return;
			}

			if (name == 'style') {
				styles += sanitizeStyleSheet(style ?? '');
				style = null;
				return;
			}

			const tag = open.pop();
			if (!tag) return;
			output += `</${tag}>`;
			depth--;
		},
	});

	parser.write(html.slice(0, maxLength));
	parser.end();

	open.reverse();
	for (const tag of open) if (tag) output += `</${tag}>`;

	return (styles && `<style>${styles}</style>`) + output;
}

const blockElements = new Set(
	(
		'address article aside blockquote body center dd details div dl dt figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr li ' +
		'main nav ol pre section table tr ul'
	).split(' ')
);

/** The readable text of HTML, with links followed by their address */
export function textFromHTML(html: string): string {
	const lines: string[] = [];
	let line = '';
	let endsWithSpace = true;
	let depth = 0;
	let removedDepth = 0;
	let preformattedDepth = 0;
	let quoteDepth = 0;
	const links: { href: string | null; label: string }[] = [];

	function write(text: string) {
		if (!text) return;
		line += text;
		endsWithSpace = /\s$/.test(text.slice(-1));
		const link = links.at(-1);
		if (link) link.label += text;
	}

	function endLine() {
		lines.push('> '.repeat(quoteDepth) + line.trimEnd());
		line = '';
		endsWithSpace = true;
	}

	function endBlock(name: string) {
		if (name != 'p' && !blockElements.has(name)) return;
		if (line) endLine();
		if (name == 'p' && /[^>\s]/.test(lines.at(-1) ?? '')) lines.push('> '.repeat(quoteDepth).trimEnd());
	}

	const parser = new Parser({
		onopentag(name, attributes) {
			if (++depth > maxParsedDepth) {
				parser.reset();
				return;
			}

			if (removedDepth || removedElements.has(name) || name == 'style') {
				removedDepth++;
				return;
			}

			endBlock(name);

			if (name == 'br') endLine();
			else if (name == 'td' || name == 'th') write(line && ' ');
			else if (name == 'li') write('- ');
			else if (name == 'pre') preformattedDepth++;
			else if (name == 'blockquote') quoteDepth++;
			else if (name == 'img') write(attributes.alt ?? '');
			else if (name == 'a') links.push({ href: linkURL(attributes.href ?? ''), label: '' });
		},
		ontext(text) {
			if (removedDepth) return;
			if (preformattedDepth) {
				write(text);
				return;
			}
			const collapsed = text.replaceAll(/\s+/g, ' ');
			write(endsWithSpace ? collapsed.trimStart() : collapsed);
		},
		onclosetag(name) {
			depth--;
			if (removedDepth) {
				removedDepth--;
				return;
			}

			if (name == 'pre') preformattedDepth--;
			endBlock(name);
			if (name == 'blockquote') quoteDepth--;

			if (name != 'a') return;
			const link = links.pop();
			if (!link?.href) return;
			const label = link.label.trim();
			const address = link.href.replace(/^mailto:/i, '');
			if (label && label != address && label + '/' != address) write(` <${address}>`);
		},
	});

	parser.write(html.slice(0, maxLength));
	parser.end();
	lines.push(line);

	return lines
		.join('\n')
		.replaceAll(/\u00ad|\u034f|[\u200b-\u200d\ufeff]/g, '')
		.trim();
}
