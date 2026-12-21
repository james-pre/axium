import type { NativeScriptConfig } from '@nativescript/core';

export default {
	id: 'app.axium',
	main: 'app/app.ts',
	appPath: 'app',
	appResourcesPath: 'native',
	bundler: 'vite',
	bundlerConfigPath: 'config/vite.js',
	cli: {
		packageManager: 'pnpm',
	},
} satisfies NativeScriptConfig;
