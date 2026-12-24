import { webPageSuffix } from './webPage.js';

/** @type {Map<string, string>} */
const ranges = new Map();

const lastCodePoint = 0x10ffff;

/** The code points a Unicode property matches, or doesn't when `negated`, as the inside of a character class */
function propertyRanges(property, negated) {
	const key = (negated ? '^' : '') + property;
	const known = ranges.get(key);
	if (known !== undefined) return known;

	const pattern = new RegExp(`\\${negated ? 'P' : 'p'}{${property}}`, 'u');
	const escape = codePoint => `\\u{${codePoint.toString(16)}}`;

	let result = '',
		start = -1;
	for (let codePoint = 0; codePoint <= lastCodePoint + 1; codePoint++) {
		const matches = codePoint <= lastCodePoint && pattern.test(String.fromCodePoint(codePoint));
		if (matches && start == -1) start = codePoint;
		if (matches || start == -1) continue;
		result += escape(start) + (codePoint - 1 > start ? '-' + escape(codePoint - 1) : '');
		start = -1;
	}

	ranges.set(key, result);
	return result;
}

/** Whether the end of some regular expression source is inside a character class */
function endsInClass(source) {
	let inClass = false;
	for (let i = 0; i < source.length; i++) {
		if (source[i] == '\\') i++;
		else if (source[i] == '[') inClass = true;
		else if (source[i] == ']') inClass = false;
	}
	return inClass;
}

const literal = /(?<=[=>(,:[!&|?{};\n]\s*|return\s*)\/(?![*/])(?:[^\\/[\n]|\\.|\[(?:[^\\\]\n]|\\.)*\])+\/[dgimsuy]*/g;

/** Replaces Unicode properties in regular expression literals, which engines without ICU data reject while loading a script. */
export function expandUnicodeProperties(code) {
	return code.replace(literal, regex =>
		regex.replace(/\\(?:([pP])\{([^}]+)\}|.)/g, (escape, kind, property, offset) => {
			if (!kind) return escape;
			const content = propertyRanges(property, kind == 'P');
			return endsInClass(regex.slice(1, offset)) ? content : `[${content}]`;
		})
	);
}

/** Lets apps and their dependencies use Unicode properties such as `\p{L}` in regular expression literals. */
export function unicodeProperties() {
	return {
		name: 'axium-unicode-properties',
		transform(code, id) {
			if (id.endsWith(webPageSuffix) || !/\\p\{/i.test(code)) return;
			return { code: expandUnicodeProperties(code), map: null };
		},
	};
}
