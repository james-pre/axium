import * as locales from '@james-pre/locales';
import type { ConstMap } from 'utilium';
import * as z from 'zod';

export const AndroidApp = z
	.strictObject({
		package: z.string().nonempty(),
		/** SHA-256 signing certificate fingerprints, as colon-separated hex */
		fingerprints: z
			.string()
			.regex(/^([\dA-F]{2}:){31}[\dA-F]{2}$/i)
			.toUpperCase()
			.array()
			.nonempty(),
	})
	.register(locales.zod, { prefix: 'android_app' });

export interface AndroidApp extends z.infer<typeof AndroidApp> {}

export const App = z.object({
	id: z.string(),
	name: z.string().optional(),
	image: z.string().optional(),
	icon: z.string().optional(),
	/** The app's official Android app, which servers trust to sign in with passkeys */
	android: AndroidApp.optional(),
});

export interface App extends z.infer<typeof App> {}

export const apps = new Map<string, App>();

/** Declaration-merge to add types */
export interface $AppPreferences {}

export type AppPreferences<K extends string> = K extends keyof $AppPreferences ? z.infer<$AppPreferences[K]> : object;

export const appPreferences = new Map<string, z.ZodObject>() as ConstMap<$AppPreferences & { [K: string]: z.ZodObject }>;
