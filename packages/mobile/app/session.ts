import {
	accountChangedAction,
	accountManager,
	accountType,
	currentAccount,
	loadAccount,
	tokenType,
	userDataKeys,
} from '@axium/mobile/account';
import { fetchAPI, setPrefix, setToken } from '@axium/client/requests';
import { AuthInfo, Passkey, Session, User, type NewSessionResponse } from '@axium/core';
import type { Feature } from '@axium/core/features';
import { text } from '@james-pre/locales';
import { ApplicationSettings, Utils } from '@nativescript/core';
import * as z from 'zod';
import { notifyPermission, resetPush, resumePush } from './push';

const SessionInfo = z.object({ ...Session.shape, user: User });
export interface SessionInfo extends z.infer<typeof SessionInfo> {}

const AccountDetails = z.object({ passkeys: Passkey.array(), sessions: Session.array(), auth: AuthInfo });
export interface AccountDetails extends z.infer<typeof AccountDetails> {}

const sessionInfoKey = 'account.session';
const detailsKey = 'account.details';

/** Saves the session with its user and the account's details, so they can be shown offline. */
export function rememberSession(session: SessionInfo, details: AccountDetails): void {
	ApplicationSettings.setString(sessionInfoKey, JSON.stringify(session));
	ApplicationSettings.setString(detailsKey, JSON.stringify(details));
}

/** The details last remembered along with the session */
export function rememberedDetails(): AccountDetails | null {
	try {
		return AccountDetails.nullable().parse(JSON.parse(ApplicationSettings.getString(detailsKey, 'null')));
	} catch {
		return null;
	}
}

/** The session last remembered for the device account's user */
export function rememberedSession(): SessionInfo | null {
	const account = currentAccount();
	const data = ApplicationSettings.getString(sessionInfoKey);
	if (!account || !data) return null;

	try {
		const session = SessionInfo.parse(JSON.parse(data));
		return session.userId == accountManager().getUserData(account, userDataKeys.userId) ? session : null;
	} catch {
		return null;
	}
}

/** Points API requests at a server without a session. */
export function useServer(origin: string): void {
	setPrefix(new URL('/api/', origin).href);
	setToken(null);
}

/** Points API requests at the device account's server with its stored session, returning whether there is one. */
export function useAccount(): boolean {
	const account = currentAccount();
	if (!account) return false;

	const manager = accountManager();
	const token = manager.peekAuthToken(account, tokenType);
	if (!token) return false;

	setPrefix(new URL('/api/', manager.getUserData(account, userDataKeys.server)).href);
	setToken(token);
	return true;
}

/** Checks a server address the user typed and returns the server's origin and name. */
export async function checkServer(address: string): Promise<{ origin: string; name: string }> {
	const trimmed = address.trim();
	if (!trimmed) throw new Error(text('mobile.login.server_missing'));

	const origin = new URL(/^https?:\/\//.test(trimmed) ? trimmed : 'https://' + trimmed).origin;
	useServer(origin);

	const { name } = await fetchAPI('GET', 'metadata');
	return { origin, name };
}

function accountName(username: string, origin: string): string {
	return `${username}@${new URL(origin).host}`;
}

/** Stores a new session as the device's Axium account, replacing an account for a different user. */
export async function saveSession(origin: string, session: Pick<NewSessionResponse, 'token'>): Promise<android.accounts.Account> {
	setPrefix(new URL('/api/', origin).href);
	setToken(session.token);

	const { user } = await fetchAPI('GET', 'session');
	const name = accountName(user.username, origin);
	const manager = accountManager();

	let account = currentAccount();
	if (account && manager.getUserData(account, userDataKeys.userId) != user.id) {
		manager.removeAccountExplicitly(account);
		account = null;
	}

	if (!account) {
		account = new android.accounts.Account(name, accountType);
		manager.addAccountExplicitly(account, null!, new android.os.Bundle());
	}

	manager.setUserData(account, userDataKeys.server, origin);
	manager.setUserData(account, userDataKeys.userId, user.id);
	manager.setAuthToken(account, tokenType, session.token);

	resetPush();
	resumePush().catch(error => console.warn('Could not resume push notifications:', error));

	return await syncAccount(user);
}

/** Lets the other apps update their widgets, which use the account's theme. */
function announceChange(): void {
	const context = Utils.android.getApplicationContext();
	const receivers = context.getPackageManager().queryBroadcastReceivers(new android.content.Intent(accountChangedAction), 0);
	for (let i = 0; i < receivers.size(); i++) {
		const { packageName, name } = receivers.get(i).activityInfo;
		context.sendBroadcast(new android.content.Intent(accountChangedAction).setClassName(packageName, name), notifyPermission);
	}
}

/**
 * Updates the device account after the user's name, username, preferences, or features change, renaming the account to match.
 * Every Axium app reads the preferences and features from the account.
 */
export async function syncAccount(
	user: Pick<User, 'name' | 'username' | 'preferences'>,
	features?: Feature[]
): Promise<android.accounts.Account> {
	const manager = accountManager();
	const account = currentAccount();
	if (!account) throw new Error(text('mobile.account.missing'));

	const updated: [string, string][] = [[userDataKeys.preferences, JSON.stringify(user.preferences)]];
	if (features) updated.push([userDataKeys.features, JSON.stringify(features)]);
	const isChanged = updated.some(([key, value]) => manager.getUserData(account, key) != value);

	manager.setUserData(account, userDataKeys.name, user.name);
	for (const [key, value] of updated) manager.setUserData(account, key, value);
	loadAccount();
	if (isChanged) announceChange();

	const name = accountName(user.username, manager.getUserData(account, userDataKeys.server));
	if (account.name == name) return account;

	const { promise, resolve, reject } = Promise.withResolvers<android.accounts.Account>();
	manager.renameAccount(
		account,
		name,
		new android.accounts.AccountManagerCallback<android.accounts.Account>({
			run(future) {
				try {
					resolve(future.getResult());
				} catch (error) {
					reject(error as Error);
				}
			},
		}),
		null!
	);
	return await promise;
}

/** Removes the account from the device. */
export function removeAccount(): void {
	const account = currentAccount();
	resetPush();
	ApplicationSettings.remove(sessionInfoKey);
	ApplicationSettings.remove(detailsKey);
	if (account) accountManager().removeAccountExplicitly(account);
	setToken(null);
}

/** Ends the session on the server, then removes the account from the device. */
export async function signOut(): Promise<void> {
	if (useAccount()) await fetchAPI('DELETE', 'session').catch(error => console.warn('Could not end the session on the server:', error));
	removeAccount();
}
