import { svelteNativePreprocess } from '@nativescript-community/svelte-native/preprocess/index.js';
import { parse } from 'svelte/compiler';

/** Shared by every Axium NativeScript app */
export const compilerOptions = {
	css: 'external',
	runes: true,
	warningFilter(warning) {
		return !warning.code.startsWith('a11y') && warning.code != 'state_referenced_locally';
	},
	experimental: {
		customRenderer: '@nativescript-community/svelte-native/dom/renderer',
	},
};

const childKeys = ['fragment', 'nodes', 'consequent', 'alternate', 'body', 'fallback', 'pending', 'then', 'catch', 'failed'];

/** Collects the end offsets of attributes without a value on elements */
function findBareAttributes(node, offsets) {
	if (Array.isArray(node)) {
		for (const child of node) findBareAttributes(child, offsets);
		return;
	}
	if (!node || typeof node != 'object') return;

	if (node.type == 'RegularElement') {
		for (const attribute of node.attributes) {
			if (attribute.type == 'Attribute' && attribute.value === true) offsets.push(attribute.end);
		}
	}

	for (const key of childKeys) findBareAttributes(node[key], offsets);
}

/**
 * Gives attributes without a value on native elements the value `true`, since Svelte sets them to an empty string
 * @todo remove once https://github.com/nativescript-community/svelte-native/pull/14 is released
 */
function bareAttributesPreprocess() {
	return {
		name: 'bare-attributes',
		markup({ content, filename }) {
			const offsets = [];
			findBareAttributes(parse(content, { filename, modern: true }).fragment, offsets);

			let code = content;
			for (const offset of offsets.sort((a, b) => b - a)) code = code.slice(0, offset) + '={true}' + code.slice(offset);
			return { code };
		},
	};
}

export const preprocess = [svelteNativePreprocess(), bareAttributesPreprocess()];

export default { compilerOptions, preprocess };
