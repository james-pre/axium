import { getConfig } from '@axium/core';
import { connect } from '@axium/server/database';
import { program } from 'commander';
import * as io from 'ioium/node';
import { styleText } from 'node:util';
import { bytes as formatBytes } from 'utilium/format';
import * as sandbox from './sandbox.js';

const cli = program.command('ai').helpGroup('Plugins:').description('CLI integration for @axium/ai');

const cli_sandbox = cli.command('sandbox').description("Manage conversations' sandboxes");

const dateFormat: Intl.DateTimeFormatOptions = { dateStyle: 'short', timeStyle: 'short' };

cli_sandbox
	.command('list')
	.alias('ls')
	.description('List the sandboxes of saved and temporary conversations, most recently changed first')
	.option('-j, --json', 'output as JSON', false)
	.action(async (options: { json: boolean }) => {
		await using _ = connect();
		const sandboxes = await sandbox.list();
		if (options.json) return console.log(JSON.stringify(sandboxes, null, '\t'));
		if (!sandboxes.length) return console.log('No sandboxes');

		for (const entry of sandboxes) {
			console.log(
				styleText('dim', entry.modified.toLocaleString(undefined, dateFormat).padEnd(20)),
				`${formatBytes(entry.used)}/${formatBytes(entry.quota)}`.padEnd(22),
				(entry.temporary ? styleText('yellow', 'temporary') : 'saved').padEnd(entry.temporary ? 19 : 9),
				(entry.userName ?? entry.userId).padEnd(20),
				entry.title || styleText('dim', entry.conversationId)
			);
		}
	});

cli_sandbox
	.command('stats')
	.description('Show combined statistics for the sandboxes and their images')
	.option('-j, --json', 'output as JSON', false)
	.action(async (options: { json: boolean }) => {
		await using _ = connect();
		const stats = await sandbox.stats();
		if (options.json) return console.log(JSON.stringify(stats, null, '\t'));

		const { images, sandboxes } = stats;
		console.log(
			'Image:',
			stats.reference,
			stats.built
				? styleText('dim', `(built ${stats.built.toLocaleString(undefined, dateFormat)})`)
				: styleText('yellow', '(not built)')
		);
		console.log('Built images:', images.count, styleText('dim', `using ${formatBytes(images.used)}`));
		console.log(
			'Sandboxes:',
			`${sandboxes.saved} saved, ${sandboxes.temporary} temporary`,
			styleText('dim', `using ${formatBytes(sandboxes.used)}/${formatBytes(sandboxes.quota)}`)
		);
	});

cli_sandbox
	.command('rebuild')
	.description('Build the sandbox image again from the latest version of its reference, running the setup script again.')
	.action(async () => {
		if (!getConfig('@axium/ai').sandbox.enabled) io.warn('The sandbox is not enabled');
		using _ = io.start('Rebuilding the sandbox image from ' + getConfig('@axium/ai').sandbox.image);
		await sandbox.rebuildImage();
		io.done();
	});
