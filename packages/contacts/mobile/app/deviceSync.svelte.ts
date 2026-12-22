import { DeviceSync } from '@axium/mobile/deviceSync.svelte';
import { text } from '@james-pre/locales';
import { DeviceContacts } from './device';
import { contactSync } from './sync';

/** Keeps the account's contacts in the phone's contacts */
export const deviceSync = new DeviceSync({
	authority: 'com.android.contacts',
	permissions: [android.Manifest.permission.READ_CONTACTS, android.Manifest.permission.WRITE_CONTACTS],
	editors: new android.content.Intent(android.content.Intent.ACTION_INSERT).setType('vnd.android.cursor.dir/contact'),
	async pull(account) {
		const sync = contactSync(account);
		await sync.pull();
		return sync;
	},
	copy: (account, userId, sync) => new DeviceContacts(account, userId, sync),
	deniedText: () => text('contacts.mobile.permission_denied'),
	discardText: () => text('contacts.mobile.discard_changes'),
});
