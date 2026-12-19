import type { NativeScriptConfig } from '@nativescript/core';

export default {
	id: 'app.axium.notes',
	main: 'app/app.ts',
	appPath: 'app',
	appResourcesPath: 'native',
	bundler: 'vite',
	bundlerConfigPath: 'vite.config.ts',
	cli: {
		packageManager: 'pnpm',
	},
} satisfies NativeScriptConfig;
