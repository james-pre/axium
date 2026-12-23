import { Command, Option } from 'commander';
import * as io from 'ioium/node';
import { spawn, spawnSync } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { connect as connectTLS } from 'node:tls';
import { styleText } from 'node:util';
import { mobileWorkspaces } from '../config/apps.js';

const avd = 'axium_pixel_9_api36';
const device = 'pixel_9';
const emulatorPort = 5554;
const serial = 'emulator-' + emulatorPort;
const memory = '2048';
/** Limits the memory Gradle uses */
const gradleArguments = '-Dorg.gradle.jvmargs=-Xmx4g';
const proxyPort = 8899;
const systemImage = 'system-images;android-36;google_apis_playstore;x86_64';
const sdkPackages = ['platform-tools', 'emulator', 'platforms;android-36', 'build-tools;36.0.0', systemImage];
const avdSettings = { 'hw.keyboard': 'yes', 'disk.dataPartition.size': '10G' };

const sdk = process.env.ANDROID_HOME;
const logs = join(import.meta.dirname, '../../../tmp/mobile');
const proxyPidPath = join(logs, 'proxy.pid');

/** Runs a command to completion and returns its output, throwing if it fails. */
function output(command, args, input) {
	const result = spawnSync(command, args, {
		encoding: 'utf8',
		input,
		stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'inherit'],
	});
	if (result.error) throw result.error;
	if (result.status) throw new Error(`${command} exited with code ${result.status}`);
	return result.stdout;
}

/** Runs a command with its output written to a log file. */
async function logged(command, args, log, cwd) {
	const file = openSync(log, 'a');
	const child = spawn(command, args, { cwd, stdio: ['ignore', file, file] });
	const [code] = await once(child, 'exit');
	if (code) throw new Error(`${command} exited with code ${code}, see ${log}`);
	return true;
}

/** Starts a process that keeps running after this script exits. */
function daemon(command, args, log) {
	const file = openSync(log, 'a');
	const child = spawn(command, args, { detached: true, stdio: ['ignore', file, file] });
	child.unref();
	return child;
}

function listening(port) {
	const { promise, resolve } = Promise.withResolvers();
	const socket = connect(port, '127.0.0.1');
	socket.once('connect', () => {
		socket.destroy();
		resolve(true);
	});
	socket.once('error', () => resolve(false));
	return promise;
}

function writeIfChanged(path, content) {
	if (existsSync(path) && readFileSync(path, 'utf8') == content) return;
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, content);
}

function updateSettings(path, settings) {
	const lines = readFileSync(path, 'utf8')
		.split('\n')
		.filter(line => line && !(line.split('=')[0] in settings));
	for (const [key, value] of Object.entries(settings)) lines.push(`${key}=${value}`);
	writeFileSync(path, lines.join('\n') + '\n');
}

async function serverCertificate(server) {
	const [host, port] = server.split(':');
	const socket = connectTLS({ host, port: Number(port ?? 443), servername: host, rejectUnauthorized: false });
	try {
		await once(socket, 'secureConnect');
		return new X509Certificate(socket.getPeerCertificate().raw).toString();
	} finally {
		socket.destroy();
	}
}

function emulatorRunning() {
	return output('adb', ['devices']).includes(serial + '\t');
}

function bootCompleted() {
	const result = spawnSync('adb', ['-s', serial, 'shell', 'getprop', 'sys.boot_completed'], {
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'ignore'],
	});
	return result.stdout?.trim() == '1';
}

async function bootEmulator() {
	const log = join(logs, 'emulator.log');
	const emulator = emulatorRunning()
		? null
		: daemon('emulator', ['-avd', avd, '-port', String(emulatorPort), '-memory', memory, '-no-snapshot-save', '-no-boot-anim'], log);
	const onExit = code => io.exit(`The emulator exited with code ${code}, see ${log}`);
	emulator?.once('exit', onExit);
	while (!bootCompleted()) await sleep(2000);
	emulator?.off('exit', onExit);
}

/** The ID of the proxy process started by this script, if it is still running */
function proxyProcess() {
	if (!existsSync(proxyPidPath)) return null;
	const pid = Number(readFileSync(proxyPidPath, 'utf8'));
	const result = spawnSync('ps', ['-p', String(pid), '-o', 'args='], { encoding: 'utf8' });
	return result.stdout.includes(join(import.meta.dirname, 'proxy.js')) ? pid : null;
}

/** The mobile workspaces for the packages, or all of them, with the Axium app first */
async function selectedApps(packages = []) {
	const workspaces = (await mobileWorkspaces()).sort((a, b) => Number(b.id == 'app.axium') - Number(a.id == 'app.axium'));
	if (!packages.length) return workspaces;

	return packages.map(name => {
		const id = name == 'mobile' || name.endsWith('/mobile') ? name : name + '/mobile';
		return workspaces.find(mobile => mobile.workspace.id == id) ?? io.exit(`${name} is not a mobile package`);
	});
}

const serverOption = new Option('--server <host:port>', "where to get the dev server's certificate").default('localhost:443');

const program = new Command('dev:mobile')
	.description('Manages the emulator and proxy used to test the mobile apps against a local dev server')
	.hook('preAction', () => {
		if (!sdk) io.exit('ANDROID_HOME is not set, run this with `npm run dev:mobile`');
		mkdirSync(logs, { recursive: true });
	});

program
	.command('start', { isDefault: true })
	.description('Start the emulator and proxy, then build and install the apps')
	.option('-p, --package <name>', 'only use this package, like "tasks" or "mobile" (repeatable)', (name, names = []) => [...names, name])
	.option('--no-build', 'install the existing builds')
	.addOption(serverOption)
	.action(async options => {
		const apps = await selectedApps(options.package);

		const missingPackages = sdkPackages.filter(name => !existsSync(join(sdk, ...name.split(';'))));
		if (missingPackages.length) {
			io.info('Installing Android SDK packages: ' + missingPackages.join(', '));
			const result = spawnSync('sdkmanager', ['--sdk_root=' + sdk, ...missingPackages], { stdio: 'inherit' });
			if (result.error || result.status)
				io.exit('Could not install the Android SDK packages, sdkmanager is in the Android command-line tools');
		}

		if (!output('emulator', ['-list-avds']).split('\n').includes(avd)) {
			io.track(`Creating ${avd}`, () =>
				output('avdmanager', ['create', 'avd', '--name', avd, '--package', systemImage, '--device', device], 'no\n')
			);
			updateSettings(join(process.env.ANDROID_AVD_HOME ?? join(homedir(), '.android/avd'), avd + '.avd/config.ini'), avdSettings);
		}

		if (!(await listening(proxyPort))) {
			const proxy = daemon(process.execPath, [join(import.meta.dirname, 'proxy.js'), String(proxyPort)], join(logs, 'proxy.log'));
			writeFileSync(proxyPidPath, String(proxy.pid));
			io.info(`Started the proxy on port ${proxyPort}`);
		}

		await io.track(`Starting ${avd}`, bootEmulator());
		output('adb', ['-s', serial, 'shell', 'settings', 'put', 'global', 'http_proxy', `10.0.2.2:${proxyPort}`]);

		const certificate = await io.tryTrack(
			`Getting the dev server's certificate from ${options.server}`,
			serverCertificate(options.server)
		);
		const networkConfig = readFileSync(join(import.meta.dirname, 'network_security.xml'), 'utf8');

		const failed = [];
		for (const { workspace, dir } of apps) {
			const certificatePath = join(dir, 'native/Android/src/debug/res/raw/dev_server.pem');
			if (certificate) writeIfChanged(certificatePath, certificate);
			if (existsSync(certificatePath)) writeIfChanged(join(dirname(certificatePath), '../xml/network_security.xml'), networkConfig);
			else io.warn(`${workspace.id} won't trust the dev server without its certificate`);

			const log = join(logs, workspace.id.replaceAll('/', '-') + '.log');
			writeFileSync(log, '');

			if (
				options.build &&
				!(await io.tryTrack(
					`Building ${workspace.id}`,
					logged('npx', ['-s', 'ns', 'build', 'android', '--no-hmr', '--gradleArgs=' + gradleArguments], log, dir)
				))
			) {
				failed.push(workspace.id);
				continue;
			}

			const apk = join(dir, 'platforms/android/app/build/outputs/apk/debug/app-debug.apk');
			if (!existsSync(apk)) {
				io.error(`${workspace.id} has not been built`);
				failed.push(workspace.id);
				continue;
			}

			if (!(await io.tryTrack(`Installing ${workspace.id}`, logged('adb', ['-s', serial, 'install', '-r', apk], log))))
				failed.push(workspace.id);
		}

		if (failed.length) io.exit('Failed: ' + failed.join(', '));
	});

program
	.command('stop')
	.description('Stop the emulator and proxy')
	.action(() => {
		if (emulatorRunning()) io.track(`Stopping ${avd}`, () => output('adb', ['-s', serial, 'emu', 'kill']));
		else io.info(`${avd} is not running`);

		const proxy = proxyProcess();
		rmSync(proxyPidPath, { force: true });
		if (proxy) io.track('Stopping the proxy', () => process.kill(proxy));
		else io.info('The proxy is not running');
	});

program
	.command('status')
	.description('Show what is running')
	.addOption(serverOption)
	.action(async options => {
		const running = emulatorRunning();
		const emulatorState = !running ? 'stopped' : bootCompleted() ? 'running' : 'booting';
		const proxyState = proxyProcess() ? 'running' : (await listening(proxyPort)) ? 'started elsewhere' : 'stopped';
		const certificate = await serverCertificate(options.server).catch(() => null);

		console.log(`Emulator      ${avd}, ${emulatorState}`);
		console.log(`Proxy         port ${proxyPort}, ${proxyState}`);
		console.log(`Dev server    ${options.server}, ${certificate ? styleText('green', 'reachable') : styleText('red', 'unreachable')}`);
		console.log();
	});

await program.parseAsync();
