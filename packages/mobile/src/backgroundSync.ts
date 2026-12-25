import type { SyncStore } from '@axium/client/sync';
import { Application, Utils } from '@nativescript/core';
import { accountInfo, currentAccount, type AccountInfo } from './account';
import { connectInBackground } from './api';

const sendJobId = 1;

const pullJobId = 2;

const regularPullJobId = 3;

/** How often to get changes for widgets, which Android delays to when it is already doing other work */
const pullInterval = Temporal.Duration.from({ hours: 1 });

let open: ((account: AccountInfo) => SyncStore) | undefined;

let pulled: ((account: AccountInfo) => Promise<unknown>) | undefined;

function jobScheduler(): android.app.job.JobScheduler {
	const { JobScheduler } = android.app.job;
	return Utils.android.getApplicationContext().getSystemService(JobScheduler.class) as android.app.job.JobScheduler;
}

/** A job with an ID that needs a connection */
function jobFor(id: number): android.app.job.JobInfo.Builder {
	const { JobInfo } = android.app.job;
	const service = new android.content.ComponentName(Utils.android.getApplicationContext(), 'app.axium.UploadJobService');
	return new JobInfo.Builder(id, service).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true);
}

/** Sends the account's changes once there is a connection, if there are any. */
export function sendLater(): void {
	const account = currentAccount();
	if (account && open?.(accountInfo(account)).pendingCount) jobScheduler().schedule(jobFor(sendJobId).build());
}

/** Gets changes from the server while the app is closed, such as when a notification is about something new. */
export function pullInBackground(): void {
	jobScheduler().schedule(jobFor(pullJobId).build());
}

/** Gets changes from the server every now and then while the app is closed, for as long as the device has widgets. */
export function pullRegularly(): void {
	if (jobScheduler().getPendingJob(regularPullJobId)) return;
	const job = jobFor(regularPullJobId).setPeriodic(pullInterval.total('milliseconds')).setRequiresBatteryNotLow(true);
	jobScheduler().schedule(job.build());
}

export function stopPullingRegularly(): void {
	jobScheduler().cancel(regularPullJobId);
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
		(parameters.getJobId() == sendJobId ? sendChanges() : pullChanges())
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
