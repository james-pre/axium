import { fetchAPI, setPrefix, setToken } from '@axium/client/requests';
import type { $API, APIParameters, Endpoint, RequestBody, Result } from '@axium/core/api';
import type { RequestMethod } from '@axium/core/requests';
import { text } from '@james-pre/locales';
import { Utils } from '@nativescript/core';
import {
	accountInfo,
	addAccount,
	currentAccount,
	hasAuthenticator,
	invalidateToken,
	MissingAuthenticatorError,
	requestToken,
	type AccountInfo,
} from './account';

interface Connection {
	account: android.accounts.Account;
	token: string;
}

let connection: Connection | null = null;

function activity(): android.app.Activity {
	const current = Utils.android.getCurrentActivity();
	if (!current) throw new Error(text('mobile.not_foreground'));
	return current;
}

/** Sets up API requests with the device's Axium account, opening the Axium app's sign-in first if there is no account. */
export async function connect(): Promise<AccountInfo> {
	if (!hasAuthenticator()) throw new MissingAuthenticatorError();

	const account = currentAccount() ?? (await addAccount(activity()));
	const info = accountInfo(account);
	const token = await requestToken(activity(), account);

	setPrefix(new URL('/api/', info.server).href);
	setToken(token);
	connection = { account, token };

	return info;
}

/** Makes an API request, asking the Axium app for a new session once if the server rejects the current one. */
export async function request<const E extends Endpoint, const M extends keyof $API[E] & RequestMethod>(
	method: M,
	endpoint: E,
	data?: RequestBody<M, E>,
	...params: APIParameters<E>
): Promise<Result<M, E>> {
	try {
		return await fetchAPI(method, endpoint, data, ...params);
	} catch (error: any) {
		if (error?.status != 401 || !connection) throw error;
	}

	invalidateToken(connection.token);
	connection.token = await requestToken(activity(), connection.account);
	setToken(connection.token);

	return await fetchAPI(method, endpoint, data, ...params);
}
