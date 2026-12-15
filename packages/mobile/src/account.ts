import { Utils } from '@nativescript/core';
import { text } from '@james-pre/locales';

export const accountType = 'app.axium';

export const tokenType = 'session';

export const userDataKeys = {
	/** The server's origin, e.g. `https://cloud.example.com` */
	server: 'server',
	userId: 'user_id',
	/** The user's display name */
	name: 'name',
} as const;

export interface AccountInfo {
	/** The Android account name, `username@host` */
	account: string;
	server: string;
	userId: string;
	name: string;
}

/** Thrown when no app on the device handles Axium accounts. */
export class MissingAuthenticatorError extends Error {
	constructor() {
		super(text('mobile.account.missing_authenticator'));
	}
}

/** Thrown when the user backs out of signing in. */
export class SignInCancelledError extends Error {
	constructor() {
		super(text('mobile.account.sign_in_cancelled'));
	}
}

export function accountManager(): android.accounts.AccountManager {
	return android.accounts.AccountManager.get(Utils.android.getApplicationContext());
}

export function hasAuthenticator(): boolean {
	const types = accountManager().getAuthenticatorTypes();
	for (let i = 0; i < types.length; i++) {
		if (types[i].type == accountType) return true;
	}
	return false;
}

export function currentAccount(): android.accounts.Account | null {
	const accounts = accountManager().getAccountsByType(accountType);
	return accounts.length ? accounts[0] : null;
}

export function accountInfo(account: android.accounts.Account): AccountInfo {
	const manager = accountManager();
	return {
		account: account.name,
		server: manager.getUserData(account, userDataKeys.server),
		userId: manager.getUserData(account, userDataKeys.userId),
		name: manager.getUserData(account, userDataKeys.name),
	};
}

function isCancellation(error: any): boolean {
	return error?.nativeException instanceof android.accounts.OperationCanceledException;
}

const mainThread = new android.os.Handler(android.os.Looper.getMainLooper());

/** Resolves with the result of an `AccountManager` operation, run on the main thread. */
function awaitResult(start: (callback: android.accounts.AccountManagerCallback<android.os.Bundle>) => void): Promise<android.os.Bundle> {
	const { promise, resolve, reject } = Promise.withResolvers<android.os.Bundle>();

	const callback = new android.accounts.AccountManagerCallback<android.os.Bundle>({
		run(future) {
			try {
				resolve(future.getResult());
			} catch (error) {
				reject(isCancellation(error) ? new SignInCancelledError() : (error as Error));
			}
		},
	});

	start(callback);

	return promise;
}

/** Opens the Axium app's sign-in flow and resolves once an account exists. */
export async function addAccount(activity: android.app.Activity): Promise<android.accounts.Account> {
	if (!hasAuthenticator()) throw new MissingAuthenticatorError();

	await awaitResult(callback =>
		accountManager().addAccount(accountType, tokenType, [], new android.os.Bundle(), activity, callback, mainThread)
	);

	const account = currentAccount();
	if (!account) throw new SignInCancelledError();
	return account;
}

/** Gets the session token, letting the Axium app prompt the user to sign in again when there is none. */
export async function requestToken(activity: android.app.Activity, account: android.accounts.Account): Promise<string> {
	const result = await awaitResult(callback =>
		accountManager().getAuthToken(account, tokenType, new android.os.Bundle(), activity, callback, mainThread)
	);

	const token = result.getString(android.accounts.AccountManager.KEY_AUTHTOKEN);
	if (!token) throw new SignInCancelledError();
	return token;
}

export function invalidateToken(token: string): void {
	accountManager().invalidateAuthToken(accountType, token);
}

/** Gets the session token without showing anything, or `null` if signing in again needs the user. */
export async function backgroundToken(account: android.accounts.Account): Promise<string | null> {
	const result = await awaitResult(callback => accountManager().getAuthToken(account, tokenType, null!, false, callback, mainThread));
	return result.getString(android.accounts.AccountManager.KEY_AUTHTOKEN);
}
