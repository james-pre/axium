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

	if (!(await isSessionExpired())) return info;

	invalidateToken(token);
	setToken(await requestToken(activity(), account));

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
