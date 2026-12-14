import { svelteNativePreprocess } from '@nativescript-community/svelte-native/preprocess/index.js';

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

export const preprocess = [svelteNativePreprocess()];
