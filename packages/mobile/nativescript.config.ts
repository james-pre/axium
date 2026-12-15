import type { NativeScriptConfig } from '@nativescript/core';

export default {
	id: 'app.axium',
	main: 'app/app.ts',
	appPath: 'app',
	appResourcesPath: 'App_Resources',
	bundler: 'vite',
	bundlerConfigPath: 'vite.config.ts',
	cli: {
		packageManager: 'pnpm',
	},
} satisfies NativeScriptConfig;
