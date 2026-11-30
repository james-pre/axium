import { count } from '@axium/server/database';
import * as io from 'ioium';
import './common.js';
import './server/api/approvals.js';
import './server/api/conversations.js';
import './server/api/gateway.js';
import './server/api/memories.js';
import './server/api/sandbox.js';
import './server/api/temporary.js';
import './server/api/timers.js';
import './server/api/voice.js';
import './memory.js';
import './node/web.js';
import { failInterrupted } from './server/generation.js';
import * as sandbox from './server/sandbox.js';
import * as llama from './node/llama.js';
import './server/api/models.js';
import { syncPreset } from './server/models.js';

export async function load() {
	await failInterrupted();
	await syncPreset();
	await llama.start();
	await sandbox.prepare();
}

export async function configChanged() {
	await sandbox.prepare();

	if (llama.settingsChanged()) {
		io.info('AI: restarting llama-server with the new settings');
		await llama.stop();
		await syncPreset();
		await llama.start();
		return;
	}

	await syncPreset();
}

export async function statusText(): Promise<string> {
	const { ai_models, ai_conversations, ai_messages, ai_memories } = await count(
		'ai_models',
		'ai_conversations',
		'ai_messages',
		'ai_memories'
	);

	return `${ai_models} models, ${ai_conversations} conversations, ${ai_messages} messages, ${ai_memories} memories`;
}
