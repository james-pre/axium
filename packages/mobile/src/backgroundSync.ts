import type { SyncStore } from '@axium/client/sync';
import { Application, Utils } from '@nativescript/core';
import { accountInfo, currentAccount, type AccountInfo } from './account';
import { connectInBackground } from './api';

const jobId = 1;

let open: ((account: AccountInfo) => SyncStore) | undefined;

function sendLater(): void {
	const account = currentAccount();
	if (!account || !open?.(accountInfo(account)).pendingCount) return;

	const { JobInfo, JobScheduler } = android.app.job;
	const context = Utils.android.getApplicationContext();
	const service = new android.content.ComponentName(context, 'app.axium.UploadJobService');
	const job = new JobInfo.Builder(jobId, service).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true).build();
	(context.getSystemService(JobScheduler.class) as android.app.job.JobScheduler).schedule(job);
}

/**
 * Sends changes made offline once there is a connection, even while the app is closed.
 * This has to be called whenever the app starts.
 * @param openStore Opens the sync store of an account
 */
export function sendInBackground(openStore: (account: AccountInfo) => SyncStore): void {
	open = openStore;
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

@NativeClass()
@JavaProxy('app.axium.UploadJobService')
export class UploadJobService extends android.app.job.JobService {
	onStartJob(parameters: android.app.job.JobParameters): boolean {
		sendChanges()
			.catch(error => {
				console.error('Could not send changes in the background:', error);
				return true;
			})
			.then(hasMore => this.jobFinished(parameters, hasMore))
			.catch(error => console.error('Could not finish sending changes:', error));
		return true;
	}

	onStopJob(): boolean {
		return true;
	}
}
