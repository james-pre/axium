import { schemas, type SyncStore } from '@axium/client/sync';
import type { AccountInfo } from '@axium/mobile/account';
import { accountSyncStore } from '@axium/mobile/sync';
import { TaskList } from '@axium/tasks/common';

declare module '@axium/client/sync' {
	interface $Objects {
		task_lists: TaskList;
	}
}

schemas.set('task_lists', TaskList);

/** The account's task lists, saved on the device so they are available offline */
export function taskSync(account: AccountInfo): SyncStore {
	return accountSyncStore(account, ['task_lists']);
}
