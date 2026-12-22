import { schemas, type SyncStore } from '@axium/client/sync';
import { Contact } from '@axium/contacts/common';
import type { AccountInfo } from '@axium/mobile/account';
import { accountSyncStore } from '@axium/mobile/sync';

declare module '@axium/client/sync' {
	interface $Objects {
		contacts: Contact;
	}
}

schemas.set('contacts', Contact);

/** The account's contacts, saved on the device so they are available offline */
export function contactSync(account: AccountInfo): SyncStore {
	return accountSyncStore(account, ['contacts']);
}
