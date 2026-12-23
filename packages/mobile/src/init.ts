import '@axium/client/locales';
import * as locales from '@james-pre/locales';
import { svelteNative } from '@nativescript-community/svelte-native';
import { registerNativeViewElement } from '@nativescript-community/svelte-native/dom';
import { PullToRefresh } from '@nativescript-community/ui-pulltorefresh';
import { Application, Device } from '@nativescript/core';
import type { Component } from 'svelte';
import App from '../lib/App.svelte';
import '../lib/styles.css';
import en from '../locales/en.json' with { type: 'json' };
import type {} from './.locale';
import { listenForIntents } from './intents';
import { loadAccount, type AccountInfo } from './account';
import { CircularProgress, LinearProgress } from './progress';
import { MaterialSwitch } from './switch';

locales.extend('en', en);

export interface InitOptions {
	/** Translations by locale, such as the plugin's `locales/en.json` */
	locales?: Record<string, object>;
}

/** Starts an Axium app with `root` as its root view. */
export default function init<Props extends object>(root: Component<Props>, options: InitOptions = {}, props?: Props): void {
	for (const [locale, data] of Object.entries(options.locales ?? {})) locales.extend(locale, data);

	const resolved = locales.resolve(Device.language);
	if (resolved) locales.use(resolved);

	// native elements shared by Axium apps, such as `<pullToRefresh>`, for use in markup
	registerNativeViewElement('pullToRefresh', () => PullToRefresh);
	registerNativeViewElement('linearProgress', () => LinearProgress);
	registerNativeViewElement('circularProgress', () => CircularProgress);
	registerNativeViewElement('switch', () => MaterialSwitch, undefined, {}, { override: true });

	listenForIntents();

	loadAccount();
	Application.on(Application.resumeEvent, () => loadAccount());
	// NativeScript resets the system bars' style right after this event
	Application.on(Application.systemAppearanceChangedEvent, () => setTimeout(loadAccount));

	void svelteNative(root, props ?? {});
}

/** Starts the app of the plugin app with the ID `app`, showing `content` once the user is signed in. */
export function initApp(app: string, content: Component<{ account: AccountInfo }>, options?: InitOptions): void {
	init(App, options, { app, content });
}
