import { count } from '@axium/server/database';
import '../common.js';
import './api.js';
import { startInbound, stopInbound } from './smtp.js';

export async function statusText(): Promise<string> {
	const { emails } = await count('emails');

	return `${emails} emails`;
}

export function load(): void {
	startInbound();
}

export async function configChanged(): Promise<void> {
	await stopInbound();
	startInbound();
}
