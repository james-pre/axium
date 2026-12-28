import { debug, warn } from 'ioium';
import * as z from 'zod';
import { App, apps } from './apps.js';
import * as features from './features.js';
import { SecretInfo, zAsyncFunction } from './schemas.js';
import { AccessControlConfig } from './access.js';

const fn = z.custom<(...args: any[]) => any>(data => typeof data === 'function');

export const PluginServerHooks = z.object({
	statusText: zAsyncFunction(z.function({ input: [], output: z.string() })).optional(),
	remove: fn.optional(),
	clean: fn.optional(),
	load: fn.optional(),
	configChanged: fn.optional(),
	pluginRemoved: fn.optional(),
	deleteUser: fn.optional(),
});

interface _InitOptions {
	force?: boolean;
	skip: boolean;
	check: boolean;
}

export interface ServerHooks {
	statusText?(): string | Promise<string>;
	remove?: (opt: { force?: boolean }) => void | Promise<void>;
	clean?: (opt: Partial<_InitOptions>) => void | Promise<void>;
	load?(): void | Promise<void>;
	/** Called after the plugin's config changes while the server is running */
	configChanged?(): void | Promise<void>;
	/** Called on every other loaded plugin when a plugin is removed */
	pluginRemoved?(name: string): void | Promise<void>;
	/** Called before a user is deleted, to delete what isn't in the database */
	deleteUser?(userId: string): void | Promise<void>;
}

export interface ClientHooks {
	run(): void | Promise<void>;
}

const PluginCommon = z.object({
	/** CLI mixin path */
	cli: z.string().optional(),
	/** The path to the hooks script */
	hooks: z.string().optional(),
	/** A map of plugin names to paths */
	integrations: z.record(z.string(), z.string()).optional(),
});

export const Plugin = z.looseObject({
	name: z.string(),
	version: z.string(),
	description: z.string().optional(),
	apps: z.array(App).optional(),
	/** Path to a directory of `<language>.json` translation files, loaded when the plugin is loaded */
	locales: z.string().optional(),
	client: PluginCommon.extend({}).optional(),
	server: PluginCommon.extend({
		http_handler: z.string().optional(),
		/** The path to the HTTP handler used by the server */
		routes: z.string().optional(),
		db: z.string().optional(),
		web_client_hooks: z.string().optional(),
	}).optional(),
	/** If set Axium can check the npm registry for updates */
	update_checks: z.boolean().nullish(),
	/** In plugin's packages, this is the default. At runtime this is the loaded config */
	config: z.record(z.string(), z.any()).optional(),
	/** What features this plugin has */
	features: z.record(features.Id, features.Config).optional(),
	access_controls: z.record(z.string(), AccessControlConfig).optional(),
});

export interface Plugin extends z.infer<typeof Plugin> {}

export const PluginInfo = z.object({
	path: z.string(),
	dirname: z.string(),
	specifier: z.string(),
	loadedBy: z.string(),
	cli: z.string().optional(),
	/** @internal */
	_hooks: PluginServerHooks.optional(),
	/** @internal */
	_client: z.any().optional(),
	isServer: z.boolean(),
	_db: z.any().optional(),
	_configPath: z.string().optional(),
	/** Information about the secrets in the plugin's config, keyed by path */
	secrets: z.record(z.string(), SecretInfo).optional(),
});

export interface PluginInfo extends z.infer<typeof PluginInfo> {}

export const PluginInternal = z.looseObject({ ...Plugin.shape, ...PluginInfo.shape });

export interface PluginInternal extends Plugin, PluginInfo {}

/** A plugin without its code or the values of its secrets */
export const PluginInAPI = PluginInternal.omit({ _hooks: true, _client: true });

export interface PluginInAPI extends z.infer<typeof PluginInAPI> {}

export const plugins = new Map<string, PluginInternal>();

/**
 * @internal
 */
export function _findPlugin(search: string): PluginInternal {
	const plugin = plugins.get(search) ?? plugins.values().find(p => p.specifier.toLowerCase() == search.toLowerCase());
	if (!plugin) throw `Can't find a plugin matching "${search}"`;
	return plugin;
}

const accessControlConfigs = new Map<string, AccessControlConfig>();

export function getAccessControlConfig(itemType: string): AccessControlConfig | undefined {
	return accessControlConfigs.get(itemType);
}

/**
 * Register what a plugin's metadata defines: apps, features, and access controls.
 * @throws if an app or access controls for an item type are already defined
 */
export function register(plugin: Plugin): void {
	for (const app of plugin.apps ?? []) {
		if (apps.has(app.id)) throw new ReferenceError(`App with ID "${app.id}" already exists.`);
	}

	for (const itemType of Object.keys(plugin.access_controls ?? {})) {
		if (accessControlConfigs.has(itemType)) throw new ReferenceError(`Access controls for "${itemType}" are already defined.`);
	}

	for (const app of plugin.apps ?? []) apps.set(app.id, app);
	for (const [itemType, config] of Object.entries(plugin.access_controls ?? {})) accessControlConfigs.set(itemType, config);
	features.add(plugin.features ?? {}, plugin.name);
}

export async function runIntegrations() {
	for (const [pluginName, plugin] of plugins) {
		const { integrations } = plugin[plugin.isServer ? 'server' : 'client']!;
		if (!integrations) continue;
		for (const [name, path] of Object.entries(integrations)) {
			if (!plugins.has(name)) continue;
			debug(`Running ${pluginName} integration with ${name}`);
			await import(new URL(path, 'file://' + plugin.dirname + '/').href).catch(e => {
				const text = e instanceof Error ? e.stack : String(e);
				warn(`Failed to load ${pluginName} integration with ${name}:\n\t${text}`);
			});
		}
	}
}

export interface $PluginConfigs {}

export const serverConfigs = new Map<string, z.ZodObject>();

export function getConfig<T extends string>(pluginName: T): T extends keyof $PluginConfigs ? $PluginConfigs[T] : Record<string, unknown> {
	const plugin = _findPlugin(pluginName);
	return plugin.config as any;
}

export const PluginUpdate = z.object({
	plugin: z.string(),
	config: z.record(z.string(), z.any()).optional(),
});

/**
 * Transforms a plugin name into a string suitable for use with file systems.
 */
export function toBaseName(pluginName: string): string {
	if (pluginName[0] == '@') pluginName = pluginName.slice(1);
	return pluginName.replaceAll('/', '_');
}
