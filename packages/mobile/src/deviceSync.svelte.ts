import type { SyncStore } from '@axium/client/sync';
import { text } from '@james-pre/locales';
import { Application, Utils } from '@nativescript/core';
import { accountInfo, accountManager, currentAccount, type AccountInfo } from './account';
import { connectInBackground } from './api';
import { hasPermissions, requestPermissions } from './permissions';
import { confirmAction, errorMessage } from './ui';

const { ContentResolver } = android.content;

/** How often Android checks the server for changes while the app is closed */
const interval = Temporal.Duration.from({ hours: 4 });

/** How long to wait for more changes before updating the phone, in milliseconds */
const changeDelay = 500;

/** An account's objects in the data Android shares between apps */
export interface DeviceCopy {
	/** Whether something was changed on the device that hasn't been sent to the server */
	readonly hasChanges: boolean;
	/**
	 * Sends changes made in other apps to the server.
	 * @returns why some of them couldn't be saved
	 */
	push(): Promise<string[]>;
	/** Makes the device's copy the same as the sync store's, except for objects that still have changes to send. */
	write(): Promise<void>;
	removeAll(): void;
	/** Runs once when syncing is turned on */
	prepare?(): void;
}

export interface DeviceSyncOptions {
	/** The authority of the Android content provider */
	authority: string;
	permissions: string[];
	/** Matches the apps that edit this kind of data, which need to see the account for that */
	editors: android.content.Intent;
	/** Brings the account's sync store up to date */
	pull(this: void, account: AccountInfo): Promise<SyncStore>;
	copy(this: void, account: android.accounts.Account, userId: string, sync: SyncStore): DeviceCopy;
	/** What to say when the user doesn't allow access */
	deniedText(this: void): string;
	/** Asks whether to discard changes that couldn't be sent */
	discardText(this: void): string;
}

/** Keeps the account's objects in the data Android shares between apps, in both directions. */
export class DeviceSync {
	public enabled = $state(false);
	public busy = $state(false);
	/** Why things changed on the phone couldn't be sent to the server */
	public issues = $state<string[]>([]);

	private syncing: Promise<unknown> = Promise.resolve();

	constructor(private readonly options: DeviceSyncOptions) {
		app.axium.sync.SyncAdapter.setListener(
			new app.axium.sync.SyncAdapter.Listener({
				onSync: completion => {
					this.syncInBackground()
						.then(() => completion.complete(true))
						.catch(error => {
							console.error('Could not sync with the phone:', errorMessage(error));
							completion.complete(false);
						});
				},
			})
		);
	}

	private copyFor(account: android.accounts.Account, sync: SyncStore): DeviceCopy {
		return this.options.copy(account, accountInfo(account).userId, sync);
	}

	/** Checks whether syncing is on, since the user can also change that in Android's settings. */
	public refresh = (): void => {
		const { authority, permissions } = this.options;
		const account = currentAccount();
		this.enabled = !!account && ContentResolver.getIsSyncable(account, authority) > 0 && hasPermissions(...permissions);
		if (this.enabled) this.showAccount(account!, true);
	};

	/** Sends changes made on the phone to the server, then updates the phone's copy. Syncs run one after another. */
	public run(sync: SyncStore): Promise<void> {
		const result = this.syncing.then(() => this.runOnce(sync));
		this.syncing = result.catch(() => {});
		return result;
	}

	private async runOnce(sync: SyncStore): Promise<void> {
		const account = currentAccount();
		if (!account || !this.enabled || !sync.ready) return;

		this.busy = true;
		const copy = this.copyFor(account, sync);
		try {
			this.issues = await copy.push();
		} finally {
			await copy.write().finally(() => (this.busy = false));
		}
	}

	/**
	 * Updates the phone's copy whenever the sync store changes.
	 * @returns a function that stops doing so
	 */
	public follow(sync: SyncStore): () => void {
		let timeout: ReturnType<typeof setTimeout> | undefined;

		const stop = sync.onChange(() => {
			clearTimeout(timeout);
			timeout = setTimeout(() => {
				this.run(sync).catch(error => console.warn('Could not sync with the phone:', errorMessage(error)));
			}, changeDelay);
		});

		this.refresh();
		Application.on(Application.resumeEvent, this.refresh);

		return () => {
			stop();
			clearTimeout(timeout);
			Application.off(Application.resumeEvent, this.refresh);
		};
	}

	/** Gets access to the phone's data, asking the user the first time. */
	public async allow(): Promise<void> {
		const activity = Utils.android.getCurrentActivity();
		if (!activity) throw new Error(text('mobile.not_foreground'));
		if (!(await requestPermissions(activity, ...this.options.permissions))) throw new Error(this.options.deniedText());
	}

	/** Sets whether the phone's apps for this data can see the account. */
	private showAccount(account: android.accounts.Account, visible: boolean): void {
		const { AccountManager } = android.accounts;
		const apps = Utils.android.getApplicationContext().getPackageManager().queryIntentActivities(this.options.editors, 0);
		const visibility = visible ? AccountManager.VISIBILITY_VISIBLE : AccountManager.VISIBILITY_UNDEFINED;
		for (let i = 0; i < apps.size(); i++)
			accountManager().setAccountVisibility(account, apps.get(i).activityInfo.packageName, visibility);
	}

	/** Starts keeping the account's objects on the phone, where other apps can use and edit them. */
	public async enable(sync: SyncStore): Promise<void> {
		const { authority } = this.options;
		const account = currentAccount();
		if (!account) return;
		await this.allow();

		ContentResolver.setIsSyncable(account, authority, 1);
		ContentResolver.setSyncAutomatically(account, authority, true);
		ContentResolver.addPeriodicSync(account, authority, new android.os.Bundle(), interval.total('seconds'));
		this.showAccount(account, true);
		this.copyFor(account, sync).prepare?.();
		this.refresh();
		await this.run(sync);
	}

	/** Removes the account's objects from the phone after sending its changes to the server, asking first if that fails. */
	public async disable(sync: SyncStore): Promise<void> {
		const { authority } = this.options;
		const account = currentAccount();
		if (!account) return;

		const copy = this.copyFor(account, sync);
		try {
			await this.run(sync);
		} catch (error) {
			console.warn("Could not send changes before removing the phone's copy:", errorMessage(error));
		}
		if (copy.hasChanges && !(await confirmAction(this.options.discardText(), text('mobile.discard')))) return;

		ContentResolver.setIsSyncable(account, authority, 0);
		ContentResolver.removePeriodicSync(account, authority, new android.os.Bundle());
		copy.removeAll();
		this.showAccount(account, false);
		this.refresh();
		this.issues = [];
	}

	/** Syncs with the server and the phone when Android asks for it, possibly without the app being open. */
	private async syncInBackground(): Promise<void> {
		this.refresh();
		if (!this.enabled) return;

		const info = await connectInBackground();
		if (!info) throw new Error('Signing in needs the user');
		const sync = await this.options.pull(info);
		await this.run(sync);
		await sync.flush();
	}
}
