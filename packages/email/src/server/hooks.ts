import { count } from '@axium/server/database';
import '../common.js';
import { startAccounts } from './accounts/session.js';
import './api.js';
import './api_accounts.js';
import { startInbound, stopInbound } from './smtp.js';

export async function statusText(): Promise<string> {
	const { emails } = await count('emails');

	return `${emails} emails`;
}

export async function load(): Promise<void> {
	startInbound();
	await startAccounts();
}

export async function configChanged(): Promise<void> {
	await stopInbound();
	startInbound();
}
