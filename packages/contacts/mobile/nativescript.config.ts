import type { NativeScriptConfig } from '@nativescript/core';

export default {
	id: 'app.axium.contacts',
	main: 'app/app.ts',
	appPath: 'app',
	appResourcesPath: 'native',
	bundler: 'vite',
	bundlerConfigPath: 'node_modules/@axium/mobile/config/vite.js',
	cli: {
		packageManager: 'pnpm',
	},
} satisfies NativeScriptConfig;
