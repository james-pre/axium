import type { SyncStore } from '@axium/client/sync';
import { accountInfo, accountManager, currentAccount, type AccountInfo } from '@axium/mobile/account';
import { connectInBackground } from '@axium/mobile/api';
import { hasPermissions, requestPermissions } from '@axium/mobile/permissions';
import { confirmAction, errorMessage } from '@axium/mobile/ui';
import { text } from '@james-pre/locales';
import { Utils } from '@nativescript/core';
import { DeviceContacts } from './device';
import { contactSync } from './sync';

const authority = 'com.android.contacts';

/** How often Android checks the server for changes while the app is closed */
const interval = Temporal.Duration.from({ hours: 4 });

const permissions = [android.Manifest.permission.READ_CONTACTS, android.Manifest.permission.WRITE_CONTACTS];

const { ContentResolver } = android.content;

export const deviceSync = $state<{
	/** Whether the account's contacts are kept in the phone's contacts */
	enabled: boolean;
	busy: boolean;
	/** Why contacts changed on the phone couldn't be sent to the server */
	issues: string[];
}>({ enabled: false, busy: false, issues: [] });

/** Checks whether contacts are kept on the phone, since the user can also change that in Android's settings. */
export function refreshDeviceSync(): void {
	const account = currentAccount();
	deviceSync.enabled = !!account && ContentResolver.getIsSyncable(account, authority) > 0 && hasPermissions(...permissions);
	if (deviceSync.enabled) showAccount(account!, true);
}

let syncing: Promise<unknown> = Promise.resolve();

/** Sends changes made on the phone to the server, then updates the phone's contacts. Syncs run one after another. */
export function syncDevice(sync: SyncStore): Promise<void> {
	const result = syncing.then(() => runSync(sync));
	syncing = result.catch(() => {});
	return result;
}

async function runSync(sync: SyncStore): Promise<void> {
	const account = currentAccount();
	if (!account || !deviceSync.enabled || !sync.ready) return;

	deviceSync.busy = true;
	const contacts = new DeviceContacts(account, accountInfo(account).userId, sync);
	try {
		deviceSync.issues = await contacts.push();
	} finally {
		await contacts.write().finally(() => (deviceSync.busy = false));
	}
}

/** Lets the app read the phone's contacts, asking the user the first time. */
export async function allowContacts(): Promise<void> {
	const activity = Utils.android.getCurrentActivity();
	if (!activity) throw new Error(text('mobile.not_foreground'));
	if (!(await requestPermissions(activity, ...permissions))) throw new Error(text('contacts.mobile.permission_denied'));
}

/** Sets whether the phone's contacts apps can see the account, which they need to edit its contacts. */
function showAccount(account: android.accounts.Account, visible: boolean): void {
	const { AccountManager } = android.accounts;
	const newContact = new android.content.Intent(android.content.Intent.ACTION_INSERT).setType('vnd.android.cursor.dir/contact');
	const apps = Utils.android.getApplicationContext().getPackageManager().queryIntentActivities(newContact, 0);
	const visibility = visible ? AccountManager.VISIBILITY_VISIBLE : AccountManager.VISIBILITY_UNDEFINED;
	for (let i = 0; i < apps.size(); i++) accountManager().setAccountVisibility(account, apps.get(i).activityInfo.packageName, visibility);
}

/** Starts keeping the account's contacts in the phone's contacts, where other apps can use and edit them. */
export async function enableDeviceSync(sync: SyncStore): Promise<void> {
	const account = currentAccount();
	if (!account) return;
	await allowContacts();

	ContentResolver.setIsSyncable(account, authority, 1);
	ContentResolver.setSyncAutomatically(account, authority, true);
	ContentResolver.addPeriodicSync(account, authority, new android.os.Bundle(), interval.total('seconds'));
	showAccount(account, true);
	new DeviceContacts(account, accountInfo(account).userId, sync).show();
	refreshDeviceSync();
	await syncDevice(sync);
}

/** Removes the account's contacts from the phone after sending its changes to the server, asking first if that fails. */
export async function disableDeviceSync(sync: SyncStore): Promise<void> {
	const account = currentAccount();
	if (!account) return;

	const contacts = new DeviceContacts(account, accountInfo(account).userId, sync);
	try {
		await syncDevice(sync);
	} catch (error) {
		console.warn('Could not send changes before removing contacts:', errorMessage(error));
	}
	if (contacts.hasChanges && !(await confirmAction(text('contacts.mobile.discard_changes'), text('contacts.mobile.discard')))) return;

	ContentResolver.setIsSyncable(account, authority, 0);
	ContentResolver.removePeriodicSync(account, authority, new android.os.Bundle());
	contacts.removeAll();
	showAccount(account, false);
	refreshDeviceSync();
	deviceSync.issues = [];
}

/** Syncs with the server and the phone when Android asks for it, possibly without the app being open. */
async function syncInBackground(): Promise<void> {
	refreshDeviceSync();
	if (!deviceSync.enabled) return;

	const info: AccountInfo | null = await connectInBackground();
	if (!info) throw new Error('Signing in needs the user');

	const sync = contactSync(info);
	await sync.pull();
	await syncDevice(sync);
}

app.axium.contacts.ContactsSyncAdapter.setListener(
	new app.axium.contacts.ContactsSyncAdapter.Listener({
		onSync(completion) {
			syncInBackground()
				.then(() => completion.complete(true))
				.catch(error => {
					console.error('Could not sync contacts:', errorMessage(error));
					completion.complete(false);
				});
		},
	})
);
