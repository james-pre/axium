import { fetchAPI, setPrefix, setToken } from '@axium/client/requests';
import { text } from '@james-pre/locales';
import { Utils } from '@nativescript/core';
import {
	accountInfo,
	addAccount,
	backgroundToken,
	currentAccount,
	hasAuthenticator,
	invalidateToken,
	MissingAuthenticatorError,
	requestToken,
	type AccountInfo,
} from './account';

function activity(): android.app.Activity {
	const current = Utils.android.getCurrentActivity();
	if (!current) throw new Error(text('mobile.not_foreground'));
	return current;
}

/** How long opening an app waits for the server to check the session, which continues after that */
const checkTimeout = Temporal.Duration.from({ seconds: 2 });

async function isSessionExpired(): Promise<boolean> {
	try {
		await fetchAPI('GET', 'session');
		return false;
	} catch (error: any) {
		return error?.status == 401;
	}
}

/**
 * Sets up API requests with the device's Axium account, opening the Axium app's sign-in first if there is no account.
 * Asks the Axium app for a new session when the server no longer accepts the stored one.
 */
export async function connect(): Promise<AccountInfo> {
	if (!hasAuthenticator()) throw new MissingAuthenticatorError();

	const account = currentAccount() ?? (await addAccount(activity()));
	const info = accountInfo(account);
	const token = await requestToken(activity(), account);

	setPrefix(new URL('/api/', info.server).href);
	setToken(token);

	async function renewIfExpired(): Promise<void> {
		if (!(await isSessionExpired())) return;
		invalidateToken(token);
		setToken(await requestToken(activity(), account));
	}

	const renewing = renewIfExpired();
	const { promise: isLate, resolve } = Promise.withResolvers<boolean>();
	setTimeout(() => resolve(true), checkTimeout.total('milliseconds'));
	if (await Promise.race([renewing.then(() => false), isLate]))
		renewing.catch(error => console.warn('Could not renew the session:', error));

	return info;
}

/** Sets up API requests without showing anything, resolving with `null` when that needs the user to sign in. */
export async function connectInBackground(): Promise<AccountInfo | null> {
	const account = currentAccount();
	const token = account && (await backgroundToken(account));
	if (!token) return null;

	const info = accountInfo(account);
	setPrefix(new URL('/api/', info.server).href);
	setToken(token);
	return info;
}
