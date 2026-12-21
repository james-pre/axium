import { config as clientConfig } from '@axium/client/cli/config';
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import * as ai from '../common.js';
import * as catalog from './catalog.js';
import { config, updateConfig } from './config.js';
import * as proxy from './proxy.js';

export interface PickerRow {
	model: string;
	label?: string;
	description?: string;
}

/** The parts of Claude Code's user settings the device writes */
export interface Managed {
	env: Record<string, string>;
	customHeadersHelper: string;
	modelPicker: { options: PickerRow[] };
	/** Auto-compact windows by model ID, in tokens */
	windows: Record<string, number>;
}

interface State {
	/** What the device last wrote to Claude Code's settings */
	written?: Managed;
	/** The last known request limit of each model, in tokens */
	limits: Record<string, number>;
}

/** Claude Code's user settings file */
export function settingsPath(): string {
	return join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'settings.json');
}

const statePath = () => join(config.data_dir, 'claude-settings.json');

function readState(): State {
	if (!existsSync(statePath())) return { limits: {} };
	return { limits: {}, ...JSON.parse(readFileSync(statePath(), 'utf8')) };
}

function writeState(state: State): void {
	mkdirSync(dirname(statePath()), { recursive: true });
	writeFileSync(statePath(), JSON.stringify(state) + '\n');
}

/** What the device last wrote to Claude Code's settings, if it is still enabled */
export function written(): Managed | undefined {
	return readState().written;
}

/** The smallest auto-compact window Claude Code accepts, in tokens */
const minimumWindow = 100_000;

/** The most tokens one request can hold, as far as is known without the model being loaded */
function requestLimit(model: ai.Model): number | undefined {
	if (model.requestContext) return model.requestContext;
	const { context, parallel } = model.options;
	if (context) return Math.floor(context / (parallel ?? 1));
}

const backgroundEnv: Record<typeof config.claude.background, Record<string, string>> = {
	haiku: {},
	assistant: {
		ANTHROPIC_DEFAULT_HAIKU_MODEL: 'assistant',
		ANTHROPIC_DEFAULT_HAIKU_MODEL_NAME: 'Assistant',
		ANTHROPIC_DEFAULT_HAIKU_MODEL_DESCRIPTION: 'The assistant role, which also runs background tasks',
	},
	conversation: {
		ANTHROPIC_DEFAULT_HAIKU_MODEL: proxy.conversationModel,
		ANTHROPIC_DEFAULT_HAIKU_MODEL_NAME: 'Conversation’s model',
		ANTHROPIC_DEFAULT_HAIKU_MODEL_DESCRIPTION: 'Background tasks use the model of their conversation',
	},
};

const shellQuote = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;

function joinWords(words: string[]): string {
	return words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
}

/** The settings for the models in `current`, saving request limits learned since the last call in `limits` and creating the proxy's key */
function managed(current: catalog.Catalog, limits: Record<string, number>): Managed {
	const { port } = config.proxy;
	const { background } = config.claude;
	proxy.key();
	const options: PickerRow[] = [];
	const windows: Record<string, number> = {};
	const seen = new Set<string>();

	function add(model: ai.Model, where: string, roles: ai.Role[]): void {
		if (seen.has(model.id) || !ai.isUsable(model) || model.failed) return;
		if (model.outputs && !model.outputs.includes('text')) return;
		seen.add(model.id);

		const limit = requestLimit(model) ?? limits[model.id];
		if (limit) limits[model.id] = limit;
		if (limit && limit >= minimumWindow) windows[model.id] = limit;

		const details = [where];
		if (roles.length) details.push('for ' + joinWords(roles));
		if (limit) details.push(`${Math.round(limit / 1000)}K context`);
		options.push({ model: model.id, label: model.name, description: details.join(', ') });
	}

	const { device, deviceRoles, server } = current;
	for (const model of device) {
		add(
			model,
			'On this device',
			ai.roles.filter(role => ai.firstServable(device, deviceRoles[role], role)?.id == model.id)
		);
	}

	if (server && clientConfig.server) {
		const host = new URL(clientConfig.server).host;
		for (const model of server.models) {
			add(
				model,
				'On ' + host,
				ai.roles.filter(role => ai.resolveRole(server.models, server.roles, role)?.id == model.id)
			);
		}
	}

	if (background != 'haiku') options.push({ model: 'claude-haiku-5-5' });

	return {
		env: { ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`, ...backgroundEnv[background] },
		customHeadersHelper: 'cat ' + shellQuote(proxy.keyPath()),
		modelPicker: { options },
		windows,
	};
}

/** Settings keys that hold values the device didn't write */
export class SettingsConflict extends Error {
	constructor(public readonly keys: string[]) {
		super(`Claude Code's settings already set ${keys.join(', ')}`);
		this.name = 'SettingsConflict';
	}
}

function readSettings(path: string): Record<string, any> {
	if (!existsSync(path)) return {};
	const settings: unknown = JSON.parse(readFileSync(path, 'utf8'));
	if (!settings || typeof settings != 'object' || Array.isArray(settings)) throw new Error(`${path} doesn't hold a JSON object`);
	return settings as Record<string, any>;
}

/** Replaces the file in one step, keeping its permissions and writing through a symbolic link */
function writeSettings(path: string, settings: Record<string, any>): void {
	const target = existsSync(path) ? realpathSync(path) : path;
	mkdirSync(dirname(target), { recursive: true });

	const temporary = `${target}.axium-${process.pid}`;
	const mode = existsSync(target) ? statSync(target).mode & 0o777 : 0o644;
	writeFileSync(temporary, JSON.stringify(settings, null, 2) + '\n', { mode });
	renameSync(temporary, target);
}

/**
 * Changes Claude Code's user settings to `wanted`, or removes what the device wrote when it's missing.
 * Keys holding values the device didn't write are only replaced with `force`; auto-compact windows set by someone else are always kept.
 * @throws {SettingsConflict} when applying `wanted` would replace other values without `force`, before changing anything
 * @returns whether the settings changed
 */
function apply(wanted: Managed | undefined, state: State, force: boolean): boolean {
	const path = settingsPath();
	const settings = readSettings(path);
	const before = state.written;
	const next = structuredClone(settings);
	const conflicts: string[] = [];

	function claim(name: string, current: unknown, previous: unknown, value: unknown, set: (value: unknown) => void): void {
		if (isDeepStrictEqual(current, value)) return;
		if (current !== undefined && !isDeepStrictEqual(current, previous) && !force) return void conflicts.push(name);
		set(value);
	}

	const env: Record<string, unknown> = { ...next.env };
	for (const name of new Set([...Object.keys(before?.env ?? {}), ...Object.keys(wanted?.env ?? {})])) {
		claim('env.' + name, env[name], before?.env[name], wanted?.env[name], value => {
			if (value === undefined) delete env[name];
			else env[name] = value;
		});
	}
	if (Object.keys(env).length) next.env = env;
	else delete next.env;

	for (const name of ['customHeadersHelper', 'modelPicker'] as const) {
		claim(name, next[name], before?.[name], wanted?.[name], value => {
			if (value === undefined) delete next[name];
			else next[name] = value;
		});
	}

	if (conflicts.length && wanted) throw new SettingsConflict(conflicts);

	const modelSettings: Record<string, Record<string, unknown>> = { ...next.modelSettings };
	const kept: Record<string, number> = {};
	for (const id of new Set([...Object.keys(before?.windows ?? {}), ...Object.keys(wanted?.windows ?? {})])) {
		const entry = { ...modelSettings[id] };
		const value = wanted?.windows[id];
		if (entry.autoCompactWindow !== undefined && entry.autoCompactWindow !== before?.windows[id]) continue;

		if (value === undefined) delete entry.autoCompactWindow;
		else {
			entry.autoCompactWindow = value;
			kept[id] = value;
		}

		if (Object.keys(entry).length) modelSettings[id] = entry;
		else delete modelSettings[id];
	}
	if (Object.keys(modelSettings).length) next.modelSettings = modelSettings;
	else delete next.modelSettings;

	const changed = !isDeepStrictEqual(next, settings);
	if (changed) writeSettings(path, next);

	const after: State = { ...state, written: wanted && { ...wanted, windows: kept } };
	if (!isDeepStrictEqual(after, readState())) writeState(after);
	return changed;
}

/**
 * Updates Claude Code's settings from the device's config and the models it can reach
 * @returns whether the settings changed
 */
export async function sync(force = false): Promise<boolean> {
	const state = readState();
	if (!config.claude.enabled) return state.written ? apply(undefined, state, force) : false;
	return apply(managed(await catalog.refresh(), state.limits), state, force);
}

/**
 * Points Claude Code at the proxy, then has the daemon run it
 * @throws {SettingsConflict} without changing anything, unless `force`
 */
export async function enable(force = false): Promise<void> {
	const state = readState();
	apply(managed(await catalog.refresh(), state.limits), state, force);
	updateConfig(() => ({ claude: { enabled: true } }));
}

/** Removes what the device wrote to Claude Code's settings, then has the daemon stop the proxy */
export function disable(): void {
	apply(undefined, readState(), false);
	updateConfig(() => ({ claude: { enabled: false } }));
}
