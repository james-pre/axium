import feature from '@axium/core/features';
import { errorText } from 'ioium';
import themeStyles from '../themes.json' with { type: 'json' };
import { reconnect } from '../socket.js';
import { getCurrentSession } from '../user.js';
import { loadFeatures } from './features.js';
import { loadLocale } from './locales.js';
import * as push from './push.js';
import * as pwa from './pwa.js';
import * as offlineFiles from './offlineFiles.js';
import { forgetSavedObjects } from './sync.js';

export async function init() {
	addEventListener('online', reconnect);
	document.addEventListener('visibilitychange', () => document.visibilityState == 'visible' && reconnect());

	const session = await getCurrentSession().catch(e => {
		if (e?.status == 401) void Promise.all([forgetSavedObjects(), offlineFiles.forget()]);
		return null;
	});
	await loadFeatures(session?.userId).catch(() => {});

	if (feature('pwa')) void pwa.register().catch(e => console.debug('Failed to register service worker:', errorText(e)));
	else void pwa.unregister().catch(() => {});

	if (session && feature('pwa')) void push.sync().catch(e => console.debug('Failed to sync push subscription:', errorText(e)));

	await loadLocale().catch(() => {});

	const themeName = session?.user?.preferences?.theme;
	if (feature('themes') && themeName && themeName !== 'default') {
		const theme = themeStyles[themeName] || {};
		for (const [prop, value] of Object.entries(theme)) document.documentElement.style.setProperty('--' + prop, value);
	}
}

interface SK_ErrorData {
	/** `app` for errors thrown with SvelteKit's `error` and `framework` for its own, like for missing pages */
	kind: 'app' | 'framework' | 'unknown';
	error: Error & { status?: number };
	event: {
		params: Record<string, unknown>;
		route: { id: string };
		url: URL;
	};
}

export function handleError({ kind, error }: SK_ErrorData) {
	if (kind != 'unknown') return error;
	console.error(error);
	return { message: errorText(error), stack: error.stack, status: error.status || 500 };
}
