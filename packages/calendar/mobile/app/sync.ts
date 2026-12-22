import { Calendar, Event } from '@axium/calendar/common';
import { fetchAPI } from '@axium/client/requests';
import { schemas, type SyncStore } from '@axium/client/sync';
import { currentSession } from '@axium/client/user';
import type { User } from '@axium/core';
import type { AccountInfo } from '@axium/mobile/account';
import { accountSyncStore } from '@axium/mobile/sync';
import { ApplicationSettings } from '@nativescript/core';

declare module '@axium/client/sync' {
	interface $Objects {
		calendars: Calendar;
		events: Event;
	}
}

schemas.set('calendars', Calendar);
schemas.set('events', Event);

/** The account's calendars and events, saved on the device so they are available offline */
export function calendarSync(account: AccountInfo): SyncStore {
	return accountSyncStore(account, ['calendars', 'events']);
}

/** What decides which shared calendars the user can change */
export type CurrentUser = Pick<User, 'id' | 'roles' | 'tags' | 'email'>;

const userKey = 'calendar.user';

/** The account's user as of the last sync, so it is known offline */
export function savedUser(account: Pick<AccountInfo, 'userId'>): CurrentUser {
	const saved = JSON.parse(ApplicationSettings.getString(userKey, 'null')) as CurrentUser | null;
	return saved?.id == account.userId ? saved : { id: account.userId, roles: [], tags: [], email: null };
}

/** Brings the calendars and events up to date, including calendars that started or stopped being shared. */
export async function pullCalendars(account: AccountInfo): Promise<SyncStore> {
	const sync = calendarSync(account);
	await sync.pull();

	const user = (await currentSession())?.user;
	if (user) {
		const { id, roles, tags, email } = user;
		ApplicationSettings.setString(userKey, JSON.stringify({ id, roles, tags: tags ?? [], email } satisfies CurrentUser));
	}

	// Changes to who calendars are shared with aren't synced
	const calendars = await fetchAPI('GET', 'users/:id/calendars', {}, account.userId);
	const known = new Set(sync.get('calendars').map(({ id }) => id));
	const isSame = calendars.length == known.size && calendars.every(({ id }) => known.has(id));
	if (isSame) sync.put('calendars', ...calendars);
	else await sync.pull(true);

	return sync;
}
