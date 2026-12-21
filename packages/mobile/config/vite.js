import { typescriptConfig } from '@nativescript/vite/typescript';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, mergeConfig } from 'vite';
import { axiumIcons } from './icons.js';
import { compilerOptions, preprocess } from './svelte.js';
import { nativeTheme } from './theme.js';

const coreRoot = dirname(fileURLToPath(import.meta.resolve('@nativescript/core/package.json')));

/** Aliases that point every `@nativescript/core` import at the app's own copy. */
function coreAliases() {
	return [
		{ find: /^@nativescript\/core\/(.+)\/index$/, replacement: `${coreRoot}/$1` },
		{ find: /^@nativescript\/core$/, replacement: coreRoot },
		{ find: /^@nativescript\/core\/(.*)$/, replacement: `${coreRoot}/$1` },
	];
}

const shims = ['console.ts', 'intl.ts'].map(file => join(import.meta.dirname, '../src', file));

/** Puts the shims in the vendor chunk, whose modules use `console` and `Intl` as they load and run before the app's own chunk. */
function axiumChunks(manualChunks) {
	return (id, meta) => {
		if (shims.includes(id.split('?')[0])) return 'vendor';
		return manualChunks(id, meta);
	};
}

const polyfills = join(import.meta.dirname, '../src/polyfills.ts');

/** Loads the shared polyfills before anything else in NativeScript's generated entry. */
function axiumPolyfills() {
	return {
		name: 'axium-polyfills',
		transform(code, id) {
			if (id != '\0virtual:entry-with-polyfills') return;
			return { code: `import ${JSON.stringify(polyfills)};\n` + code, map: null };
		},
	};
}

function isCoreAlias(alias) {
	return alias.find instanceof RegExp && alias.find.source.startsWith('^@nativescript\\/core');
}

/**
 * Builds the Vite configuration shared by every Axium NativeScript app.
 * @param {import('vite').ConfigEnv} env
 * @returns {import('vite').UserConfig}
 */
function axiumViteConfig({ mode }) {
	const config = mergeConfig(typescriptConfig({ mode }), {
		plugins: [axiumPolyfills(), axiumIcons(), svelte({ configFile: false, compilerOptions, preprocess })],
		resolve: {
			conditions: ['svelte-custom-renderer', 'svelte'],
			preserveSymlinks: false,
		},
	});

	config.resolve.alias = [...coreAliases(), ...config.resolve.alias.filter(alias => !isCoreAlias(alias))];

	// NativeScript is not Node.js, so packages' browser variants replace their Node.js-only ones
	config.resolve.mainFields = ['module', 'react-native', 'browser', 'main'];

	const { postcss } = config.css;
	config.css.postcss =
		typeof postcss == 'object' ? { ...postcss, plugins: [...postcss.plugins, nativeTheme()] } : { plugins: [nativeTheme()] };

	// Minifiers add `px` to unitless sizes, which NativeScript reads as physical pixels instead of device-independent ones
	config.build.cssMinify = false;

	const { output } = config.build.rolldownOptions;
	output.manualChunks = axiumChunks(output.manualChunks);

	return config;
}

export default defineConfig(axiumViteConfig);
