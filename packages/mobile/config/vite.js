import { svelteConfig } from '@nativescript/vite/svelte';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, mergeConfig } from 'vite';
import { nativeTheme } from './theme.js';
import { webPages } from './webPage.js';

const coreRoot = dirname(fileURLToPath(import.meta.resolve('@nativescript/core/package.json')));

/** Aliases that point every `@nativescript/core` import at the app's own copy. */
function coreAliases() {
	return [
		{ find: /^@nativescript\/core\/(.+)\/index$/, replacement: `${coreRoot}/$1` },
		{ find: /^@nativescript\/core$/, replacement: coreRoot },
		{ find: /^@nativescript\/core\/(.*)$/, replacement: `${coreRoot}/$1` },
	];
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

/** Fails the build when native classes weren't compiled, which `@nativescript/vite` ignores and Android needs to start them. */
function compiledNativeClasses() {
	return {
		name: 'axium-compiled-native-classes',
		generateBundle(_, bundle) {
			for (const { fileName, code } of Object.values(bundle))
				if (/\bNativeClass\(/.test(code ?? ''))
					this.error(`${fileName} has native classes that were not compiled, which needs TypeScript 6 in the app's dependencies`);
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
	const config = mergeConfig(svelteConfig({ mode }), {
		plugins: [axiumPolyfills(), webPages(), compiledNativeClasses()],
		resolve: { preserveSymlinks: false },
		css: { postcss: { plugins: [nativeTheme()] } },
	});

	config.resolve.alias = [...coreAliases(), ...config.resolve.alias.filter(alias => !isCoreAlias(alias))];

	// NativeScript is not Node.js, so packages' browser variants replace their Node.js-only ones
	config.resolve.mainFields = ['module', 'react-native', 'browser', 'main'];

	return config;
}

export default defineConfig(axiumViteConfig);
