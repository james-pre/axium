import { plugins } from '@axium/core';
import { Option, program } from 'commander';
import * as io from 'ioium/node';
import { createWriteStream, writeFileSync, type WriteStream } from 'node:fs';
import { styleText, type InspectColor } from 'node:util';
import { _throw, capitalize } from 'utilium';
import * as z from 'zod';
import * as db from '../db/index.js';
import { generateTypes } from '../db/typegen.js';
import { sharedOptions as opts } from './common.js';

const axiumDB = program.command('db').alias('database').description('Manage the database');

export async function dbInitTables(assumeYes: boolean = false) {
	const info = db.getUpgradeInfo();
	const schema = db.schema.getFull({ exclude: Object.keys(info.current) });
	const delta = db.delta.compute({ tables: {}, indexes: {}, scripts: [] }, schema);
	if (db.delta.isEmpty(delta)) return;
	for (const text of db.delta.display(delta)) console.log(text);
	if (!assumeYes) await io.assertYes(null);
	db.connect();
	await db.delta.apply(delta);
	Object.assign(info.current, schema.versions);
	Object.assign(info.acl, schema.acl);
	db.setUpgradeInfo(info);
}

axiumDB
	.command('init')
	.description('Initialize the database')
	.addOption(opts.force)
	.option('-s, --skip', 'If the user, database, or schema already exists, skip trying to create it.', false)
	.addOption(new Option('-t, --tables-only', 'Only initialize tables').conflicts('skip'))
	.addOption(opts.check)
	.addOption(opts.assumeYes)
	.action(async function axium_db_init() {
		const opt = this.optsWithGlobals();
		if (!opt.tablesOnly) await db.init(opt);
		await dbInitTables(opt.assumeYes);
	});

axiumDB
	.command('status')
	.alias('stats')
	.description('Check the status of the database')
	.action(async () => {
		try {
			db.connect();
			console.log(await db.statText());
		} catch {
			io.error('Unavailable');
			process.exitCode = 1;
		}
	});

axiumDB
	.command('drop')
	.description('Drop the Axium database and user')
	.addOption(opts.force)
	.action(async opt => {
		db.connect();
		const stats = await db.count('users', 'passkeys', 'sessions');

		if (!opt.force)
			for (const key of ['users', 'passkeys', 'sessions'] as const) {
				if (stats[key] == 0) continue;

				io.warn(`Database has existing ${key}. Use --force if you really want to drop the database.`);
				process.exit(2);
			}

		db._sql('DROP DATABASE axium', 'Dropping database');
		db._sql('REVOKE ALL PRIVILEGES ON SCHEMA public FROM axium', 'Revoking schema privileges');
		db._sql('DROP USER axium', 'Dropping user');

		db.updateHBA(content => {
			io.track('Checking for Axium HBA configuration', () => !content.includes(db._pgHba) && _throw('missing.'));
			return io.track('Removing Axium HBA configuration', () => content.replace(db._pgHba, ''));
		});
	});

axiumDB
	.command('wipe')
	.description('Wipe the database')
	.addOption(opts.force)
	.action(async opt => {
		const tables = new Map<keyof db.Schema, string>();

		for (const [plugin, schema] of db.schema.getFiles()) {
			const accessControls = Object.keys(plugins.get(plugin)?.access_controls ?? {}).map(itemType => `acl.${itemType}` as const);
			for (const table of new Set([...schema.wipe, ...accessControls]) as Set<keyof db.Schema>) {
				const maybePlugin = tables.get(table);
				tables.set(table, maybePlugin ? `${maybePlugin}, ${plugin}` : plugin);
			}
		}

		await using _ = io.track('Connecting to database', db.connect);

		if (!opt.force) {
			const stats = await db.count(...tables.keys());
			const nonEmpty = Object.entries(stats)
				.filter(([, v]) => v)
				.map(([k]) => k);
			if (nonEmpty.length) {
				io.exit(`Some tables are not empty, use --force if you really want to wipe them: ${nonEmpty.join(', ')}`, 2);
			}
		}

		const maxTableName = Math.max(5, ...tables.keys().map(t => t.length));

		console.log('Table' + ' '.repeat(maxTableName - 5), '|', 'Plugin(s)');
		console.log('-'.repeat(maxTableName), '|', '-'.repeat(20));
		for (const [table, plugins] of [...tables].sort((a, b) => a[0].localeCompare(b[0]))) {
			console.log(table + ' '.repeat(maxTableName - table.length), '|', plugins);
		}

		await io.assertYes('Are you sure you want to wipe these tables and any dependents');

		await db.database.deleteFrom(tables.keys().toArray()).execute();
	});

/** Get the schema of the versions applied to the database, excluding plugins that are not initialized */
function getCurrentSchema(): db.schema.ActiveSchema {
	const { current } = db.getUpgradeInfo();
	const exclude = plugins
		.keys()
		.filter(name => !(name in current))
		.toArray();
	return db.schema.getFull({ overrideVersions: current, exclude });
}

axiumDB
	.command('check')
	.description('Check the structure of the database')
	.option('-s, --strict', 'Throw errors instead of emitting warnings for most column problems')
	.option('-C, --use-current', 'Check against the schema currently in use rather than what is expected at runtime')
	.action(async opt => {
		await using _ = io.track('Connecting to database', db.connect);

		const schemas = await io.track('Getting schema metadata', db.database.introspection.getSchemas());

		io.start('Checking for acl schema');
		if (!schemas.find(s => s.name == 'acl')) io.exit('missing.');
		io.done();

		const tableMetadata = await io.track(
			'Getting table metadata',
			Promise.all([db.database.introspection.getTables(), db.database.withSchema('acl').introspection.getTables()]).then(md =>
				md.flat()
			)
		);

		const tables = Object.fromEntries(tableMetadata.map(t => [t.schema == 'public' ? t.name : `${t.schema}.${t.name}`, t]));

		const schema = io.track('Resolving database schemas', () => (opt.useCurrent ? getCurrentSchema() : db.schema.getFull()));

		for (const [name, table] of Object.entries(schema.tables)) {
			await db.checkTableTypes(name as keyof db.Schema, table, opt, tableMetadata);
			delete tables[name];
		}

		io.start('Checking for extra tables');
		const unchecked = Object.keys(tables).join(', ');
		if (!unchecked.length) io.done();
		else if (opt.strict) io.exit(unchecked);
		else {
			io.done(true);
			io.warn(unchecked);
		}

		io.start('Checking for missing constraints');
		const missing = await db.missingConstraints(schema.tables);
		const missingNames = Object.entries(missing)
			.flatMap(([table, constraints]) => Object.keys(constraints).map(name => `${table}.${name}`))
			.join(', ');
		if (!missingNames.length) io.done();
		else if (opt.strict) io.exit(missingNames);
		else {
			io.done(true);
			io.warn(missingNames + ' (run `axium db fix` to add them)');
		}
	});

axiumDB
	.command('fix')
	.description('Change the database to match the schema currently in use, such as by adding missing constraints')
	.option('--dry-run', 'Rollback changes instead of committing them')
	.action(async opt => {
		await using _ = db.connect();

		const missing = await db.missingConstraints(getCurrentSchema().tables);

		const repair = db.delta.Version.parse({
			delta: true,
			alter_tables: Object.fromEntries(Object.entries(missing).map(([table, add_constraints]) => [table, { add_constraints }])),
		});

		if (db.delta.isEmpty(repair)) {
			console.log('Nothing to fix.');
			return;
		}

		for (const text of db.delta.display(repair)) console.log(text);
		await io.assertYes();
		await db.delta.apply(repair, opt.dryRun);
		if (opt.dryRun) io.warn('--dry-run: No changes were applied.');
	});

axiumDB
	.command('clean')
	.description('Remove expired rows')
	.addOption(opts.force)
	.action(async opt => {
		await db.clean(opt);
	});

axiumDB.command('rotate-password').description('Generate a new password for the database user and store it').action(db.rotatePassword);

axiumDB
	.command('json-schema')
	.description('Get the JSON schema for the database configuration file')
	.option('-j, --json', 'values are JSON encoded')
	.action(opt => {
		const schema = z.toJSONSchema(db.schema.SchemaFile, { io: 'input' });
		console.log(opt.json ? JSON.stringify(schema, null, 4) : schema);
	});

axiumDB
	.command('typegen')
	.description('Generate TypeScript types for the tables in a database schema file')
	.argument('<schema>', 'The path to the schema file')
	.option('-o, --output <path>', 'Where to write the generated module instead of stdout')
	.addOption(
		new Option(
			'--columns <module>',
			'The module exporting the schemas of bound columns as `columns`, relative to the output'
		).conflicts('tablesOnly')
	)
	.option('--tables-only', 'Do not add the tables to the schema of the server')
	.action((path, opt) => {
		const file = io.readJSON(path, db.schema.SchemaFile);
		const types = generateTypes(db.schema.resolveFile(path, file), opt);
		if (opt.output) writeFileSync(opt.output, types);
		else process.stdout.write(types);
	});

axiumDB
	.command('upgrade')
	.alias('update')
	.alias('up')
	.description('Upgrade the database to the latest version')
	.argument('[plugins...]', 'Filter plugins to upgrade')
	.option('--dry-run', 'Rollback changes instead of committing them')
	.action(async function axium_db_upgrade(filter, opt) {
		db.connect();
		const upgrade = db.initUpgrade(filter);

		if (!upgrade) {
			console.log('Already up to date.');
			return;
		}

		await io.assertYes();

		await db.applyUpgrade(upgrade, opt.dryRun);
	});

axiumDB
	.command('upgrade-history')
	.alias('update-history')
	.description('Show the history of database upgrades')
	.action(() => {
		const info = db.getUpgradeInfo();

		if (!info.upgrades.length) {
			console.log('No upgrade history.');
			return;
		}

		for (const up of info.upgrades) {
			console.log(styleText(['whiteBright', 'underline'], up.timestamp.toLocaleString()) + ':');

			for (const [name, from] of Object.entries(up.from)) {
				console.log(name, styleText('dim', from.toString() + '->') + styleText('blueBright', up.to[name].toString()));
			}
		}
	});

interface DBVersionInfo {
	name: string;
	current: number;
	latest: number;
	available: number;
}

function colorCurrent(info: DBVersionInfo): InspectColor {
	if (info.current > Math.max(info.latest, info.available)) return 'magentaBright';
	if (info.current > info.latest && info.current <= info.available) return 'cyanBright';
	if (info.current >= info.latest) return 'greenBright';
	return 'yellowBright';
}

axiumDB
	.command('versions')
	.description('Show information about database versions')
	.action(() => {
		const { current: currentVersions } = db.getUpgradeInfo();

		const lengths = { name: 4, current: 7, latest: 6, available: 9 };
		const entries: DBVersionInfo[] = [];

		for (const [name, file] of db.schema.getFiles()) {
			const available = file.versions.length - 1;
			const latest = file.latest ?? available;
			const current = currentVersions[name];
			entries.push({ name, latest, available, current });
			lengths.name = Math.max(lengths.name || 0, name.length);
			lengths.current = Math.max(lengths.current || 0, current.toString().length);
			lengths.latest = Math.max(lengths.latest || 0, latest.toString().length);
			lengths.available = Math.max(lengths.available || 0, available.toString().length);
		}

		console.log(
			...(['name', 'current', 'latest', 'available'] as const).map(key =>
				styleText(['whiteBright', 'underline'], capitalize(key).padStart(lengths[key]))
			)
		);

		for (const entry of entries) {
			console.log(
				entry.name.padStart(lengths.name),
				styleText(colorCurrent(entry), entry.current.toString().padStart(lengths.current)),
				entry.latest.toString().padStart(lengths.latest),
				entry.available.toString().padStart(lengths.available)
			);
		}
	});

axiumDB
	.command('export-schema')
	.description('Export the DB schema')
	.addOption(new Option('-f, --format <format>', 'Output format').choices(['sql', 'graph']).default('sql'))
	.option('-o, --output <file>', 'Output file path')
	.action(async opt => {
		await using _ = db.connect();
		const schema = db.schema.getFull();

		const it = opt.format == 'sql' ? db.schema.toSQL(schema) : db.schema.toGraph(schema);
		const out = opt.output ? createWriteStream(opt.output) : process.stdout;

		for (const data of it) out.write(data);

		if (opt.output) (out as WriteStream).close();
	});
