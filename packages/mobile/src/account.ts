import themes from '@axium/client/themes' with { type: 'json' };
import type { Preferences } from '@axium/core';
import feature, { use as useFeatures, type Feature } from '@axium/core/features';
import { text } from '@james-pre/locales';
import { Application, CSSUtils, Utils } from '@nativescript/core';

export const accountType = 'app.axium';

export const tokenType = 'session';

/** Sent by the Axium app to the others when the account's preferences change, which include the theme */
export const accountChangedAction = 'app.axium.ACCOUNT_CHANGED';

/**
 * @internal
 */
export const userDataKeys = {
	/** The server's origin, e.g. `https://cloud.example.com` */
	server: 'server',
	userId: 'user_id',
	/** The user's display name */
	name: 'name',
	/** The user's preferences, as JSON */
	preferences: 'preferences',
	/** The features enabled for the user, as JSON */
	features: 'features',
} as const;

export interface AccountInfo {
	/** The Android account name, `username@host` */
	account: string;
	server: string;
	userId: string;
	name: string;
	preferences: Partial<Preferences>;
	features: Feature[];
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

function _json<T>(key: string, value: string, defaultValue: T): T {
	if (!value) return defaultValue;

	try {
		return JSON.parse(value);
	} catch (e) {
		console.error(`Failed to parse account info JSON (${key}): ${String(e)}`);
		return defaultValue;
	}
}

export function accountInfo(account: android.accounts.Account): AccountInfo {
	const manager = accountManager();

	return {
		account: account.name,
		server: manager.getUserData(account, userDataKeys.server),
		userId: manager.getUserData(account, userDataKeys.userId),
		name: manager.getUserData(account, userDataKeys.name),
		preferences: _json(userDataKeys.preferences, manager.getUserData(account, userDataKeys.preferences), {}),
		features: _json(userDataKeys.features, manager.getUserData(account, userDataKeys.features), []),
	};
}

export let theme = 'default';

export function isLightTheme(): boolean {
	const variables: Record<string, string> = themes[theme as keyof typeof themes] ?? {};
	return variables['color-scheme'] == 'light';
}

/** Matches the system bars' icons to the theme and removes the tint Android adds behind the navigation buttons. */
function styleSystemBars(): void {
	const window = Utils.android.getCurrentActivity()?.getWindow();
	if (!window) return;

	if (android.os.Build.VERSION.SDK_INT >= 29) window.setNavigationBarContrastEnforced(false);
	const light = isLightTheme();
	const controller = new androidx.core.view.WindowInsetsControllerCompat(window, window.getDecorView());
	controller.setAppearanceLightStatusBars(light);
	controller.setAppearanceLightNavigationBars(light);
}

const themeClasses = ['default', ...Object.keys(themes)].map(theme => 'theme-' + theme);

export function loadAccount(account = currentAccount()): void {
	if (!account) {
		console.warn('No account to load');
		theme = 'default';
		styleSystemBars();
		return;
	}

	const info = accountInfo(account);
	useFeatures(info.features);

	theme = feature('themes') && info.preferences.theme && info.preferences.theme in themes ? info.preferences.theme : 'default';
	const root = Application.getRootView();
	if (root) Application.applyCssClass(root, themeClasses, 'theme-' + theme);
	else {
		for (const themeClass of themeClasses) CSSUtils.removeSystemCssClass(themeClass);
		CSSUtils.pushToSystemCssClasses('theme-' + theme);
	}
	styleSystemBars();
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
