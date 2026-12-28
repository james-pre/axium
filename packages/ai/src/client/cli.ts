import { config } from '@axium/client/cli/config';
import { fetchAPI } from '@axium/client/requests';
import { configCommand } from '@james-pre/config/cli';
import { program } from 'commander';
import * as io from 'ioium/node';
import { spawn } from 'node:child_process';
import { styleText } from 'node:util';
import ByteSize from '@james-pre/byte-size';
import * as ai from '../common.js';
import * as llama from '../node/llama.js';
import * as models from '../node/models.js';
import { shellQuote } from '../node/shell.js';
import * as claude from './claude.js';
import { config as deviceConfig, configManager } from './config.js';
import * as local from './local.js';
import * as proxy from './proxy.js';
import { setTimeout } from 'node:timers/promises';

const cli = program.command('ai').helpGroup('Plugins:').description('CLI integration for @axium/ai');

configCommand(cli, configManager, { defaultType: 'user', sensitive: ['hf_token'] }).description('Manage this device’s AI settings');

/** The gateway URL and this client's session token */
function gateway(): { url: string; token: string } {
	if (!config.server || !config.token) io.exit('Not logged in. Run `axc login` first.', 4);
	return { url: new URL('/api/ai/gateway', config.server).href, token: config.token };
}

/**
 * Checks that a model or role can be used. The gateway resolves roles on each request,
 * so a role keeps working when its first model becomes unavailable.
 */
async function checkModel(requested: string): Promise<void> {
	const { models, roles } = await fetchAPI('GET', 'ai/models');
	const usable = models.filter(ai.isUsable);
	const role = ai.Role.safeParse(requested);

	if (usable.some(model => model.id == requested)) return;
	if (!role.success) {
		io.exit(`Unknown or unavailable model "${requested}". Available: ${[...usable.map(model => model.id), ...ai.roles].join(', ')}`, 2);
	}
	if (!ai.resolveRole(models, roles, role.data)) io.exit(`No model is available for the ${role.data} role`, 3);
}

/** Environment variables that point Anthropic and OpenAI clients at the gateway */
async function environment(model: string = 'coding'): Promise<Record<string, string>> {
	const { url, token } = gateway();
	await checkModel(model);

	return {
		ANTHROPIC_BASE_URL: url,
		ANTHROPIC_AUTH_TOKEN: token,
		ANTHROPIC_MODEL: model,
		ANTHROPIC_DEFAULT_OPUS_MODEL: model,
		ANTHROPIC_DEFAULT_SONNET_MODEL: model,
		ANTHROPIC_DEFAULT_HAIKU_MODEL: model,
		CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
		OPENAI_BASE_URL: url + '/v1',
		OPENAI_API_KEY: token,
		OPENAI_MODEL: model,
	};
}

/** The device's models, connecting to its llama-server when it runs */
async function localModels(): Promise<ai.Model[]> {
	await local.connect().catch(error => io.warn(io.errorText(error)));
	return (await local.getModels()).models;
}

async function serverModels(): Promise<Pick<ai.Models, 'models' | 'roles'> | undefined> {
	if (!config.token) return;
	return await fetchAPI('GET', 'ai/models').catch(error => {
		io.warn('Could not get the server’s models: ' + io.errorText(error));
		return undefined;
	});
}

function printModel(model: ai.Model, serves: ai.Role[]): void {
	const status = ai.isUsable(model) ? styleText('green', model.status) : styleText('yellow', model.status);
	const progress = model.progress?.total.bytes
		? ` ${Math.floor((Number(model.progress.done) / Number(model.progress.total)) * 100)}%`
		: '';
	console.log(
		'  ' + styleText('bold', model.name),
		styleText('dim', model.id),
		status + progress,
		styleText('blueBright', model.size.toLocaleString()),
		serves.length ? styleText('cyan', `(${serves.join(', ')})`) : ''
	);
}

const cli_models = cli
	.command('models')
	.description('List the models on this device and the server')
	.action(async () => {
		const [device, server] = await Promise.all([localModels(), serverModels()]);
		const deviceRoles = local.getRoles();

		console.log(styleText('whiteBright', 'This device:'));
		for (const model of device)
			printModel(
				model,
				ai.roles.filter(role => ai.firstServable(device, deviceRoles[role], role)?.id == model.id)
			);
		if (!device.length) console.log(styleText('dim', '  No models. Add one with `axc ai models add <repository>`.'));

		if (!server) return;
		console.log(styleText('whiteBright', 'Server:'));
		for (const model of server.models) {
			printModel(
				model,
				ai.roles.filter(role => ai.resolveRole(server.models, server.roles, role)?.id == model.id)
			);
		}
	});

/** Shows a download's progress until it finishes */
async function followDownload(id: string, events: AsyncGenerator<llama.RouterEvent>): Promise<void> {
	const model = await models.get(id);
	if (model?.status != 'downloading') return;

	io.start('Downloading ' + model.name);
	for await (const event of events) {
		if (event.model != model.source) continue;

		if (event.event == 'download_failed') throw new Error('The download failed: ' + JSON.stringify(event.data ?? {}));
		if (event.event == 'download_finished') break;
		if (event.event != 'download_progress') continue;

		let done = 0,
			total = 0;
		for (const file of Object.values(event.data as Record<string, llama.FileProgress>)) {
			done += file.done;
			total += file.total;
		}
		if (done < total) io.progress(done, total, undefined, `${ByteSize.format(done)}/${ByteSize.format(total)}`);
	}
	io.done();
}

cli_models
	.command('add')
	.description('Download a model from Hugging Face to this device')
	.argument('<repository>', 'the Hugging Face repository, e.g. unsloth/gemma-4-E4B-it-GGUF')
	.argument('[quantization]', 'e.g. Q4_K_M; asked for when not given')
	.option('-n, --name <name>', 'the display name')
	.option('-i, --id <id>', 'the model ID, from the name by default')
	.option('--no-wait', 'return once the download starts')
	.action(async (repository: string, quantization: string | undefined, options: { name?: string; id?: string; wait: boolean }) => {
		await local.connect().catch(io.exit);

		io.start('Getting ' + repository);
		const details = await local.details(repository).catch(io.exit);
		io.done();

		const fit = (quant: ai.HubQuant) => ({ device: 'fits in VRAM', host: 'needs RAM', none: styleText('red', 'too large') })[quant.fit];

		quantization ??= await io.select(
			'Quantization',
			details.quants.map(quant => ({ name: `${quant.tag} (${quant.size.toLocaleString()}, ${fit(quant)})`, value: quant.tag }))
		);

		const name = options.name ?? ai.nameFromRepo(details.base ?? details.repo);
		const id = ai.ModelId.parse(options.id ?? ai.modelIdFrom(name));

		const controller = new AbortController();
		const events = await llama.follow(controller.signal).catch(io.exit);

		const model = await local.add({ id, name, repo: details.repo, quant: quantization }).catch(io.exit);
		console.log(`Added ${styleText('bold', model.name)} ${styleText('dim', `(${model.id})`)}`);

		if (options.wait) await followDownload(id, events).catch(io.exit);
		controller.abort();
	});

cli_models
	.command('remove')
	.alias('rm')
	.description('Delete a model from this device')
	.argument('<id>')
	.option('-y, --yes', 'do not ask for confirmation')
	.action(async (id: string, options: { yes?: boolean }) => {
		await local.connect().catch(io.exit);
		if (!options.yes) await io.assertYes(`Delete ${id} and its files?`);
		await local.remove(id).catch(io.exit);
		console.log('Deleted', id);
	});

for (const action of ['load', 'unload'] as const) {
	cli_models
		.command(action)
		.description(`${action == 'load' ? 'Load' : 'Unload'} a model on this device`)
		.argument('<id>')
		.action(async (id: string) => {
			await local.connect().catch(io.exit);
			if (!(await models.get(id))) io.exit(`There is no local model "${id}"`, 2);
			await llama[action](id).catch(io.exit);
		});
}

cli_models
	.command('search')
	.description('Search Hugging Face for models to add')
	.argument('<query...>')
	.action(async (query: string[]) => {
		const results = await local.search(query.join(' ')).catch(io.exit);
		for (const repo of results) {
			console.log(styleText('bold', repo.id), styleText('dim', `${repo.downloads.toLocaleString()} downloads, ${repo.likes} likes`));
		}
	});

const cli_roles = cli
	.command('roles')
	.description('Show which model each role uses: the first usable model in this device’s list, then the server’s')
	.action(async () => {
		const [device, server] = await Promise.all([localModels(), serverModels()]);
		const deviceRoles = local.getRoles();

		for (const role of ai.roles) {
			const onDevice = ai.firstServable(device, deviceRoles[role], role);
			const onServer = server && ai.resolveRole(server.models, server.roles, role);
			const using = onDevice
				? `${onDevice.name} ${styleText('dim', '(this device)')}`
				: onServer
					? `${onServer.name} ${styleText('dim', '(server)')}`
					: styleText('yellow', 'none');

			const list = deviceRoles[role].length ? styleText('dim', ` [${deviceRoles[role].join(', ')}]`) : '';
			console.log(styleText('bold', role.padEnd(10)), using + list);
		}
	});

cli_roles
	.command('set')
	.description('Set the local models a role uses, most preferred first; none clears the list')
	.argument('<role>', ai.roles.join(', '))
	.argument('[models...]')
	.action((role: string, ids: string[]) => {
		const parsed = ai.Role.safeParse(role);
		if (!parsed.success) io.exit(`Unknown role "${role}". Roles: ${ai.roles.join(', ')}`, 2);
		local.setRoles({ [parsed.data]: ids });
	});

cli.command('create-env')
	.description('Print shell exports that point Anthropic and OpenAI clients at the AI gateway, using this client’s session')
	.option('-m, --model <id>', 'a model or role to use instead of the coding role')
	.action(async (options: { model?: string }) => {
		for (const [name, value] of Object.entries(await environment(options.model))) {
			console.log(`export ${name}=${shellQuote(value)}`);
		}
	});

cli.command('claude')
	.description(
		'Run Claude Code against the AI gateway with only self-hosted models, using this client’s session. Other arguments are passed to Claude Code.'
	)
	.option('-m, --model <id>', 'a model or role to use instead of the coding role')
	.argument('[args...]')
	.allowUnknownOption()
	.action(async (args: string[], options: { model?: string }) => {
		const variables = await environment(options.model);
		const child = spawn('claude', ['--settings', JSON.stringify({ env: variables }), ...args], {
			stdio: 'inherit',
			env: { ...process.env, ...variables },
		});

		child.on('error', error => io.exit('Could not run Claude Code: ' + io.errorText(error), 5));
		child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
	});

const cli_claude = cli
	.command('claude-code')
	.description(
		'Have Claude Code use this device’s proxy, which reaches Claude with your Claude login and self-hosted models with your Axium login'
	);

/** How long to wait between checks of the proxy */
const proxyCheckInterval = Temporal.Duration.from({ milliseconds: 500 });

/** Waits briefly for the daemon to start or stop the proxy after a config change */
async function proxyRunning(expected: boolean): Promise<boolean> {
	for (let attempt = 0; attempt < 10; attempt++) {
		if ((await proxy.isRunning()) == expected) return expected;
		await setTimeout(proxyCheckInterval.total('milliseconds'));
	}
	return !expected;
}

cli_claude
	.command('enable')
	.description('Point Claude Code’s user settings at the proxy and add the self-hosted models to its model picker and subagents')
	.option('-f, --force', 'replace Claude Code settings this device didn’t write')
	.action(async (options: { force?: boolean }) => {
		await local.connect().catch(() => {});

		try {
			await claude.enable(options.force);
		} catch (error) {
			if (!(error instanceof claude.SettingsConflict)) io.exit(error);
			io.exit(`${error.message}. Run again with --force to replace them.`, 2);
		}

		console.log('Updated', claude.settingsPath());
		const written = claude.written();
		const rows = written?.modelPicker.options.length ?? 0;
		console.log(`Added ${rows} ${rows == 1 ? 'model' : 'models'} to Claude Code’s model picker. Restart Claude Code to use them.`);
		const agents = Object.keys(written?.agents ?? {}).length;
		if (agents) console.log(`Added ${agents} ${agents == 1 ? 'subagent' : 'subagents'} to`, claude.agentsPath());
		if (!config.token) io.warn('This device isn’t logged in to an Axium server, so only its own models were added. Run `axc login`.');

		if (!(await proxyRunning(true))) {
			io.warn('The Axium client daemon isn’t running the proxy, so Claude Code can’t reach any model until it does.');
		}
	});

cli_claude
	.command('disable')
	.description('Remove what this device added to Claude Code’s user settings')
	.action(async () => {
		claude.disable();
		console.log('Updated', claude.settingsPath());
		if (await proxyRunning(false)) io.warn('The proxy is still running; it stops once the daemon notices the change.');
	});

cli_claude
	.command('status')
	.description('Show whether Claude Code uses the proxy and which models it adds')
	.action(async () => {
		const { enabled, background } = deviceConfig.claude;
		const { port } = deviceConfig.proxy;
		console.log(styleText('bold', 'Enabled:'), enabled ? styleText('green', 'yes') : 'no');
		console.log(
			styleText('bold', 'Proxy:'),
			`127.0.0.1:${port}`,
			(await proxy.isRunning()) ? styleText('green', 'running') : styleText('yellow', 'not running')
		);
		console.log(styleText('bold', 'Background tasks:'), background);

		const written = claude.written();
		if (!written) return;
		console.log(styleText('bold', 'Models:'));
		for (const row of written.modelPicker.options) {
			console.log('  ' + styleText('bold', row.label ?? row.model), styleText('dim', row.model), row.description ?? '');
		}

		const agents = Object.keys(written.agents ?? {});
		if (!agents.length) return;
		console.log(styleText('bold', 'Subagents:'));
		for (const file of agents) console.log('  ' + file.replace(/\.md$/, ''));
	});
