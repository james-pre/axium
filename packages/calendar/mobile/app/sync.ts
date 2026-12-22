import { pullCalendars as pull, syncedTypes } from '@axium/calendar/client/sync';
import type { SyncStore } from '@axium/client/sync';
import { currentSession } from '@axium/client/user';
import type { User } from '@axium/core';
import type { AccountInfo } from '@axium/mobile/account';
import { accountSyncStore } from '@axium/mobile/sync';
import { ApplicationSettings } from '@nativescript/core';

/** The account's calendars and events, saved on the device so they are available offline */
export function calendarSync(account: AccountInfo): SyncStore {
	return accountSyncStore(account, syncedTypes);
}

/** What decides which shared calendars the user can change */
export type CurrentUser = Pick<User, 'id' | 'roles' | 'tags' | 'email'>;

const userKey = 'calendar.user';

/** The account's user as of the last sync, so it is known offline */
export function savedUser(account: Pick<AccountInfo, 'userId'>): CurrentUser {
	const saved = JSON.parse(ApplicationSettings.getString(userKey, 'null')) as CurrentUser | null;
	return saved?.id == account.userId ? saved : { id: account.userId, roles: [], tags: [], email: null };
}

/** Brings the calendars and events up to date, along with what the user can do with them. */
export async function pullCalendars(account: AccountInfo): Promise<SyncStore> {
	const sync = calendarSync(account);
	await pull(sync, account.userId);

	const user = (await currentSession())?.user;
	if (user) {
		const { id, roles, tags, email } = user;
		ApplicationSettings.setString(userKey, JSON.stringify({ id, roles, tags: tags ?? [], email } satisfies CurrentUser));
	}

	return sync;
}
