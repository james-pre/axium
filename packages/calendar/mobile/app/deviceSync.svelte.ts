import { DeviceSync } from '@axium/mobile/deviceSync.svelte';
import { text } from '@james-pre/locales';
import { DeviceCalendars } from './device';
import { refreshReminders } from './reminders.svelte';
import { pullCalendars } from './sync';

/** Keeps the account's calendars in the phone's calendars */
export const deviceSync = new DeviceSync({
	authority: 'com.android.calendar',
	permissions: [android.Manifest.permission.READ_CALENDAR, android.Manifest.permission.WRITE_CALENDAR],
	editors: new android.content.Intent(android.content.Intent.ACTION_INSERT).setType('vnd.android.cursor.dir/event'),
	async pull(account) {
		const sync = await pullCalendars(account);
		refreshReminders(sync, account.userId);
		return sync;
	},
	copy: (account, userId, sync) => new DeviceCalendars(account, userId, sync),
	deniedText: () => text('calendar.mobile.permission_denied'),
	discardText: () => text('calendar.mobile.discard_changes'),
});
