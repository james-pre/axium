import * as locales from '@james-pre/locales';
import { Device } from '@nativescript/core';
import en from '../locales/en.json' with { type: 'json' };
import type {} from './.locale';
import { registerNativeViewElement } from '@nativescript-community/svelte-native/dom';
import { PullToRefresh } from '@nativescript-community/ui-pulltorefresh';

locales.extend('en', en);

export default function init() {
	const resolved = locales.resolve(Device.language);
	if (resolved) locales.use(resolved);

	// native elements shared by Axium apps, such as `<pullToRefresh>`, for use in markup
	registerNativeViewElement('pullToRefresh', () => PullToRefresh);
}
