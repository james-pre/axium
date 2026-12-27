import { serverConfigs, toBaseName } from '@axium/core';
import { loadPlugin, trackPluginLoading, type PluginLoadOptions } from '@axium/core/node/plugins';
import * as jpConfig from '@james-pre/config';
import * as io from 'ioium/node';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path/posix';
import { deepAssign, deepClone } from 'utilium';
import * as z from 'zod';
import { ServerConfig } from './config_schema.js';
import { dirs, logger, systemDir } from './io.js';
import * as secrets from './secrets.js';
import './state.js';

export interface LoadOptions extends jpConfig.LoadOptions {
	plugins: PluginLoadOptions;
}

/** Names of plugins whose `load` hook has run in this process */
export const startedPlugins = new Set<string>();

async function loadPlugins(path: string, file: { plugins?: string[] }, options: Partial<LoadOptions>): Promise<void> {
	for (const pluginPath of file.plugins ?? []) {
		const plugin = await loadPlugin('server', pluginPath, path, options.plugins);
		if (!plugin) continue;
		const serverConfig = serverConfigs.get(plugin.name);
		if (serverConfig) {
			plugin.config ||= {};

			// Checks on the whole config, like refinements, can only run once a file is merged in
			const partialConfig = z.deepPartial(z.object(serverConfig.shape));

			let configPath;
			for (const dir of [systemDir, ...dirs]) {
				configPath = join(dir, 'plugins', toBaseName(plugin.name) + '.json');
				if (!existsSync(configPath)) continue;

				try {
					const data = io.readJSON(configPath, partialConfig);
					serverConfig.parse(deepAssign(deepClone(plugin.config), data, { replaceArrays: true }));
					deepAssign(plugin.config, data, { replaceArrays: true });
					io.debug(`Loaded config for plugin ${plugin.name} from ${configPath}`);
				} catch (e: any) {
					io.warn(`Failed to load config for plugin ${plugin.name} at ${configPath}: ${e}`);
				}
			}
			plugin._configPath = configPath;
			secrets.apply(serverConfig, plugin.config, plugin.name);

			const parsed = serverConfig.safeParse(plugin.config);
			if (parsed.success) Object.assign(plugin.config, parsed.data);
			else io.warn(`Invalid config for plugin ${plugin.name}: ${z.prettifyError(parsed.error)}`);
			plugin.secrets = secrets.describe(serverConfig, plugin.name);
		}

		if (!options.plugins?.reload || !startedPlugins.has(plugin.name)) continue;

		try {
			await plugin._hooks?.configChanged?.();
		} catch (e) {
			io.warn(`Failed to apply new config for plugin ${plugin.name}: ${io.errorText(e)}`);
		}
	}
}

export const configManager = new jpConfig.Manager(ServerConfig, { enableIncludes: true, system: 'axium/config' })
	.$loadOptions<LoadOptions>()
	.on('change', () => {
		secrets.apply(configManager.schema, configManager.data);
		logger.detach(io);
		if (config.log.console) logger.attach(io, { output: config.log.level });
		io._setDebugOutput(config.debug);
	})
	.on('create', path => io.debug('Created config file', path))
	.on('write', path => io.debug('Wrote config to', path))
	.on('reload', () => {
		secrets.load();
		secrets.apply(configManager.schema, configManager.data);
		io.info('Reloaded configuration files');
	})
	.on('load_error', (path, stage, error) => {
		switch (stage) {
			case 'create':
				return io.debug('Failed to create configuration file:', error.message);
			case 'read':
				return io.debug(`Can not load invalid configuration file ${path}: ${error.message}`);
			case 'parse':
				return io.debug(`Loading invalid config from ${path} (${error.message})`);
		}
	})
	.on('load', path => io.debug('Loaded config:', path))
	.on('post_load', (path, file, options) => trackPluginLoading(loadPlugins(path, file, options)));

export function hostname(): string {
	return new URL(config.origin).hostname;
}

/** The absolute path of the web app's handler, which is configured relative to the config file */
export function buildPath(): string {
	const file = configManager.files.toArray().findLast(file => file.data.web?.build);
	return file ? resolve(dirname(file.path), file.data.web!.build!) : config.web.build;
}

export const config = configManager.data;

export default config;

/**
 * Find the path to the config file(s)
 * This array should roughly be in the order of most global to most local.
 */
export function findConfigPaths(): string[] {
	const paths = dirs.map(dir => join(dir, 'config.json'));
	if (process.env.AXIUM_CONFIG && !paths.includes(process.env.AXIUM_CONFIG)) paths.push(process.env.AXIUM_CONFIG);
	return paths;
}

export function loadConfigFromDirs(options: Partial<LoadOptions>) {
	for (const path of findConfigPaths()) {
		configManager.loadFile(path, { ...options, optional: true });
	}
}
