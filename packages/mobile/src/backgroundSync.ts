import type { SyncStore } from '@axium/client/sync';
import { Application, Utils } from '@nativescript/core';
import { accountInfo, currentAccount, type AccountInfo } from './account';
import { connectInBackground } from './api';

const sendJobId = 1;

const pullJobId = 2;

let open: ((account: AccountInfo) => SyncStore) | undefined;

let pulled: ((account: AccountInfo) => Promise<unknown>) | undefined;

/** Runs the job with an ID once there is a connection. */
function schedule(id: number): void {
	const { JobInfo, JobScheduler } = android.app.job;
	const context = Utils.android.getApplicationContext();
	const service = new android.content.ComponentName(context, 'app.axium.UploadJobService');
	const job = new JobInfo.Builder(id, service).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true).build();
	(context.getSystemService(JobScheduler.class) as android.app.job.JobScheduler).schedule(job);
}

function sendLater(): void {
	const account = currentAccount();
	if (account && open?.(accountInfo(account)).pendingCount) schedule(sendJobId);
}

/** Gets changes from the server while the app is closed, such as when a notification is about something new. */
export function pullInBackground(): void {
	schedule(pullJobId);
}

/**
 * Sends changes made offline once there is a connection, even while the app is closed.
 * This has to be called whenever the app starts.
 * @param openStore Opens the sync store of an account
 * @param onpull Runs after {@link pullInBackground} got changes, such as to save what isn't synced
 */
export function sendInBackground(
	openStore: (account: AccountInfo) => SyncStore,
	onpull?: (account: AccountInfo) => Promise<unknown>
): void {
	open = openStore;
	pulled = onpull;
	Application.on(Application.suspendEvent, sendLater);
}

/** Sends the account's changes, returning whether some have to be tried again later. */
async function sendChanges(): Promise<boolean> {
	const account = await connectInBackground();
	if (!account || !open) return false;
	const sync = open(account);
	await sync.flush();
	return !!sync.pendingCount;
}

/** Gets the account's changes, returning whether that has to be tried again later. */
async function pullChanges(): Promise<boolean> {
	const account = await connectInBackground();
	if (!account || !open) return false;
	await open(account).pull();
	await pulled?.(account);
	return false;
}

@NativeClass()
@JavaProxy('app.axium.UploadJobService')
export class UploadJobService extends android.app.job.JobService {
	onStartJob(parameters: android.app.job.JobParameters): boolean {
		(parameters.getJobId() == pullJobId ? pullChanges() : sendChanges())
			.catch(error => {
				console.error('Could not sync in the background:', error);
				return true;
			})
			.then(hasMore => this.jobFinished(parameters, hasMore))
			.catch(error => console.error('Could not finish syncing:', error));
		return true;
	}

	onStopJob(): boolean {
		return true;
	}
}
