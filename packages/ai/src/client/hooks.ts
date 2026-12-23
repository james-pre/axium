import { addListener } from '@axium/client/socket';
import * as io from 'ioium/node';
import { mkdirSync, watch } from 'node:fs';
import { basename, dirname } from 'node:path';
import * as llama from '../node/llama.js';
import * as models from '../node/models.js';
import * as claude from './claude.js';
import { configManager } from './config.js';
import './local.js';
import * as proxy from './proxy.js';

async function applyConfig(): Promise<void> {
	if (!llama.settingsChanged()) return await models.syncPreset();

	io.info('AI: restarting llama-server with the new settings');
	await llama.stop();
	await models.syncPreset();
	await llama.start();
}

/** How often the daemon looks for model changes that weren't announced */
const refreshInterval = Temporal.Duration.from({ minutes: 5 });

/** How long the daemon waits for model changes to settle before updating harness settings */
const settleDelay = Temporal.Duration.from({ seconds: 3 });

/** How long the daemon waits for writes to the config file to finish before reading it */
const configDelay = Temporal.Duration.from({ milliseconds: 500 });

let harnessTimer: NodeJS.Timeout | undefined;

async function applyHarnesses(): Promise<void> {
	if (proxy.isWanted()) await proxy.start();
	else await proxy.stop();
	await claude.sync();
}

/** Runs or stops the proxy and updates the settings of harnesses that use it, once calls stop for `delay` */
function updateHarnesses(delay: Temporal.Duration = new Temporal.Duration()): void {
	clearTimeout(harnessTimer);
	harnessTimer = setTimeout(() => {
		applyHarnesses().catch(error => io.warn('AI: could not update the proxy or harness settings:', io.errorText(error)));
	}, delay.total('milliseconds'));
}

/** Runs the device's llama-server and the proxy while the daemon runs, following changes to the device's AI config */
export async function daemon(): Promise<void> {
	updateHarnesses();
	setInterval(updateHarnesses, refreshInterval.total('milliseconds'));
	addListener('ai.model', () => updateHarnesses(settleDelay));
	addListener('ai.model.remove', () => updateHarnesses(settleDelay));
	llama.events.on('event', () => updateHarnesses(settleDelay));
	llama.events.on('ready', () => updateHarnesses(settleDelay));

	const path = configManager.findPath('user');
	mkdirSync(dirname(path), { recursive: true });
	let timer: NodeJS.Timeout | undefined;
	watch(dirname(path), (_, filename) => {
		if (filename != basename(path)) return;
		clearTimeout(timer);
		timer = setTimeout(() => {
			configManager.reloadFiles();
			void applyConfig().catch(error => io.error('AI: could not apply the config:', io.errorText(error)));
			updateHarnesses();
		}, configDelay.total('milliseconds'));
	});

	await models.syncPreset();
	await llama.start();
}
