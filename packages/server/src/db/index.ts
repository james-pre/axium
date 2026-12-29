import { Passkey, VerificationRole, type Preferences, type UserInternal } from '@axium/core';
import { Severity } from '@axium/core/audit';
import { plugins } from '@axium/core/plugins';
import * as zt from '@james-pre/zod-temporal';
import * as io from 'ioium/node';
import type * as kysely from 'kysely';
import { sql } from 'kysely';
import { jsonObjectFrom } from 'kysely/helpers/postgres';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { styleText } from 'node:util';
import pg from 'pg';
import type { Entries, Expand } from 'utilium';
import * as z from 'zod';
import { config, configManager } from '../config.js';
import { localDir, systemDir } from '../io.js';
import * as jobs from '../jobs.js';
import * as secrets from '../secrets.js';

import { bindColumns, json, type WithColumns } from './columns.js';
import { connect, database } from './connection.js';

import * as delta from './delta.js';
import * as schema from './schema.js';
import type { Tables } from './tables.js';

export { connect, database, delta, schema };

pg.types.setTypeParser(pg.types.builtins.INT8, BigInt);

// Dates without a time are midnight UTC, so they don't depend on the server's time zone
pg.types.setTypeParser(pg.types.builtins.DATE, day => new Date(day));
pg.defaults.parseInputDatesAsUTC = true;

// @ts-expect-error 2339
BigInt.prototype.toJSON = function (this: bigint) {
	return Number(this);
};

export interface DBAccessControl {
	itemId: string;
	userId?: string | null;
	role?: string | null;
	tag?: string | null;
	createdAt: kysely.Generated<Date>;
}

export type DBBool<K extends string> = { [key in K]?: boolean | null };

// Helpers

export async function count<const TB extends keyof Schema>(...tables: TB[]): Promise<{ [K in TB]: bigint }> {
	return await database
		.selectNoFrom(eb =>
			tables.map(t =>
				eb
					.selectFrom(t as any)
					.select(database.fn.countAll<bigint>() as any)
					.as(t)
			)
		)
		.$castTo<Record<TB, bigint>>()
		.executeTakeFirstOrThrow();
}

export type TablesMatching<T> = (string & keyof Schema) & keyof { [K in keyof Schema as Schema[K] extends T ? K : never]: null };

/**
 * Select the user with the id from the userId column of a table, placing it in the `user` property.
 */
export function userFromId<TB extends TablesMatching<{ userId: string }>, const DB extends Schema = Schema>(
	builder: kysely.ExpressionBuilder<DB, TB>
): kysely.AliasedRawBuilder<UserInternal, 'user' | TB> {
	const eb = builder as kysely.ExpressionBuilder<Schema, TablesMatching<{ userId: string }>>;
	return jsonObjectFrom(eb.selectFrom('users').selectAll().whereRef('id', '=', 'userId'))
		.$notNull()
		.$castTo<UserInternal>()
		.as('user');
}

/**
 * Used for `update ... set ... from`
 */
export function values<R extends Record<string, unknown>, A extends string>(records: R[], alias: A) {
	if (!records?.length) throw new Error('Can not create values() with empty records array');
	// Assume there's at least one record and all records
	// have the same keys.
	const keys = Object.keys(records[0]);

	// Transform the records into a list of lists such as
	// ($1, $2, $3), ($4, $5, $6)
	const values = sql.join(records.map(r => sql`(${sql.join(keys.map(k => r[k]))})`));

	// Create the alias `v(id, v1, v2)` that specifies the table alias
	// AND a name for each column.
	const wrappedAlias = sql.ref(alias);
	// oxlint-disable-next-line typescript/unbound-method
	const wrappedColumns = sql.join(keys.map(sql.ref));
	const aliasSql = sql`${wrappedAlias}(${wrappedColumns})`;

	// Finally create a single `AliasedRawBuilder` instance of the
	// whole thing. Note that we need to explicitly specify
	// the alias type using `.as<A>` because we are using a
	// raw sql snippet as the alias.
	return sql<R>`(values ${values})`.as<A>(aliasSql);
}

// Stuff for the CLI

export interface Stats {
	users: bigint;
	passkeys: bigint;
	sessions: bigint;
}

export async function statText(): Promise<string> {
	try {
		const stats = await count('users', 'passkeys', 'sessions');
		return `${stats.users} users, ${stats.passkeys} passkeys, ${stats.sessions} sessions`;
	} catch (error: any) {
		throw typeof error == 'object' && 'message' in error ? error.message : error;
	}
}

export interface OpOptions {
	force?: boolean;
}

export interface InitOptions extends OpOptions {
	skip: boolean;
	check: boolean;
}

export function shouldRecreate(opt: InitOptions): boolean {
	if (opt.skip) {
		io.warn('already exists. (skipped)');
		return true;
	}

	if (opt.force) {
		io.warn('already exists. (re-creating)');
		return false;
	}

	io.warn('already exists. Use --skip to skip or --force to re-create.');
	throw 2;
}

export function findHBA(): string {
	const hbaShowResult = io.trackCommand('Finding pg_hba.conf', 'sudo', '-u', 'postgres', 'psql', '-c', 'SHOW hba_file');

	const hbaPath = io.track('Resolving pg_hba.conf path', () => {
		const result = hbaShowResult.match(/^\s*(.+\.conf)\s*$/m)?.[1]?.trim();
		if (!result) throw 'failed. You will need to add password-based auth for the axium user manually.';
		return result;
	});

	io.debug(`Found pg_hba.conf at ${hbaPath}`);

	return hbaPath;
}

export function getHBA(): string {
	return io.track('Reading HBA configuration', () => readFileSync(findHBA(), 'utf-8'));
}

export function updateHBA(transform: (content: string) => string) {
	let path: string, newContent: string;

	try {
		path = findHBA();
		const content = io.track('Reading HBA configuration', () => readFileSync(path, 'utf-8'));
		newContent = transform(content);
	} catch (e) {
		io.warn(e);
		return;
	}

	io.track('Writing HBA configuration', () => writeFileSync(path, newContent));
}

/** @internal @hidden */
export const _pgHba = `
local axium axium md5
host  axium axium 127.0.0.1/32 md5
host  axium axium ::1/128 md5
`;

/** @internal @hidden */
export const _sql = (command: string, message: string) => io.trackCommand(message, 'sudo', '-u', 'postgres', 'psql', '-c', command);
/** Shortcut to output a warning if an error is thrown because relation already exists */
export const warnExists = io.someWarnings([/\w+ "[\w.]+" already exists/, 'already exists.']);

export async function init(opt: InitOptions): Promise<void> {
	if (!config.db.password) {
		const password = randomBytes(32).toBase64();
		secrets.set('db.password', password);
		configManager.set('db.password', password);
		io.debug('Generated and stored the database password');
	}

	io.trackCommand('Checking for sudo', 'which', 'sudo');
	io.trackCommand('Checking for psql', 'which', 'psql');

	try {
		_sql('CREATE DATABASE axium', 'Creating database');
	} catch (error) {
		if (error != 'database "axium" already exists') throw error;
		if (!shouldRecreate(opt)) {
			_sql('DROP DATABASE axium', 'Dropping database');
			_sql('CREATE DATABASE axium', 'Re-creating database');
		}
	}

	const createQuery = `CREATE USER axium WITH ENCRYPTED PASSWORD '${config.db.password}' LOGIN`;
	try {
		_sql(createQuery, 'Creating user');
	} catch (error: any) {
		if (error != 'role "axium" already exists') throw error;
		if (!shouldRecreate(opt)) {
			_sql('REVOKE ALL PRIVILEGES ON SCHEMA public FROM axium', 'Revoking schema privileges');
			_sql('DROP USER axium', 'Dropping user');
			_sql(createQuery, 'Re-creating user');
		}
	}

	_sql('GRANT ALL PRIVILEGES ON DATABASE axium TO axium', 'Granting database privileges');
	_sql('GRANT ALL PRIVILEGES ON SCHEMA public TO axium', 'Granting schema privileges');
	_sql('ALTER DATABASE axium OWNER TO axium', 'Setting database owner');

	updateHBA(content => {
		io.track('Checking for Axium HBA configuration', () => {
			if (content.includes(_pgHba)) throw 'already exists.';
		});

		return io.track('Adding Axium HBA configuration', () => content.replace(/^local\s+all\s+all.*$/m, `$&\n${_pgHba}`));
	});

	_sql('SELECT pg_reload_conf()', 'Reloading configuration');

	io.track('Connecting to database', connect);

	await io.track('Creating schema acl', database.schema.createSchema('acl').execute()).catch(warnExists);
}

const columns = {
	verifications: { role: VerificationRole },
	passkeys: { deviceType: Passkey.shape.deviceType },
	jobs: { input: json(z.unknown()), state: z.literal(['queued', 'running', 'failed']) },
	audit_log: { severity: z.enum(Severity) },
};

bindColumns(columns);

export interface Schema extends WithColumns<Omit<Tables, 'users'>, typeof columns> {
	users: Expand<
		Tables['users'] & {
			preferences: kysely.Generated<Preferences>;
		}
	>;
	[key: `acl.${string}`]: DBAccessControl & Record<string, unknown>;
}

const VersionMap = z.record(z.string(), z.int32().nonnegative());

export const UpgradesInfoEntry = z.object({ timestamp: zt.instant(), from: VersionMap, to: VersionMap });

export interface UpgradesInfoEntry extends z.infer<typeof UpgradesInfoEntry> {}

export const UpgradesInfo = z.object({
	current: VersionMap.default({}),
	/** The access control tables last applied, by item type */
	acl: z.record(z.string(), schema.Table).default({}),
	upgrades: UpgradesInfoEntry.array().default([]),
});

export interface UpgradesInfo extends z.infer<typeof UpgradesInfo> {}

const upgradesFilePath = join(process.getuid?.() == 0 ? systemDir : localDir(), 'db_upgrades.json');

export function getUpgradeInfo(): UpgradesInfo {
	if (!existsSync(upgradesFilePath)) io.writeJSON(upgradesFilePath, { current: {}, upgrades: [] });
	return io.readJSON(upgradesFilePath, UpgradesInfo);
}

export function setUpgradeInfo(info: UpgradesInfo): void {
	io.writeJSON(upgradesFilePath, info);
}

export interface Upgrade {
	delta: delta.Version;
	info: UpgradesInfo;
}

function upgradeVersions(file: schema.SchemaFile, currentVersion: number): delta.Version {
	let versions = file.versions.slice(currentVersion + 1);

	const v0 = file.versions[0];
	if (v0.delta) throw 'Initial version can not be a delta';

	for (const [i, v] of versions.toReversed().entries()) {
		if (v.delta || v == v0) continue;
		versions = [delta.compute(v0, v), ...versions.slice(-i)];
		break;
	}

	return delta.collapse(versions as delta.Version[]);
}

/**
 * Compute the changes to a plugin's access control tables since they were last applied.
 * Tables not applied yet are compared against the plugin's own declaration of them, if it has one.
 */
function upgradeAccessControls(pluginName: string, file: schema.SchemaFile, info: UpgradesInfo): delta.Version {
	const declared = schema.resolveFile(pluginName, file);
	const from: schema.SchemaDecl = { tables: {}, indexes: {}, scripts: [] },
		to: schema.SchemaDecl = { tables: {}, indexes: {}, scripts: [] };

	for (const [itemType, config] of Object.entries(plugins.get(pluginName)?.access_controls ?? {})) {
		const table = `acl.${itemType}`;

		if (info.acl[itemType]) {
			from.tables[table] = info.acl[itemType];
			Object.assign(from.indexes, schema.accessControlIndexes(itemType));
		} else if (declared.tables[table]) {
			from.tables[table] = declared.tables[table];
			Object.assign(from.indexes, schema.indexesOn(declared.indexes, table));
		}

		to.tables[table] = info.acl[itemType] = schema.accessControlTable(itemType, config);
		Object.assign(to.indexes, schema.accessControlIndexes(itemType));
	}

	return delta.compute(from, to);
}

export function initUpgrade(filter?: string[]): Upgrade | null {
	const deltas: delta.Version[] = [];

	const info = getUpgradeInfo();

	let empty = true;

	const from: Record<string, number> = {},
		to: Record<string, number> = {};

	for (const [name, vSchema] of schema.getFiles()) {
		if (filter?.length && !filter.includes(name)) continue;
		if (!(name in info.current)) throw 'Plugin is not initialized: ' + name;

		const currentVersion = info.current[name];
		const target = vSchema.latest ?? vSchema.versions.length - 1;

		if (currentVersion < target) {
			from[name] = currentVersion;
			to[name] = target;

			info.current[name] = target;

			const vDelta = upgradeVersions(vSchema, currentVersion);

			deltas.push(vDelta);

			console.log(
				'Upgrading',
				name,
				styleText('dim', currentVersion.toString() + '->') + styleText('blueBright', target.toString()) + ':'
			);
			if (!delta.isEmpty(vDelta)) empty = false;
			for (const text of delta.display(vDelta)) console.log(text);
		}

		const aclDelta = upgradeAccessControls(name, vSchema, info);
		if (delta.isEmpty(aclDelta)) continue;

		deltas.push(aclDelta);
		empty = false;
		console.log('Upgrading access controls for', name + ':');
		for (const text of delta.display(aclDelta)) console.log(text);
	}

	info.upgrades.push({ timestamp: Temporal.Now.instant(), from, to });

	return empty ? null : { delta: delta.collapse(deltas), info };
}

/** @param dryRun Undo the changes afterwards */
export async function applyUpgrade(upgrade: Upgrade, dryRun?: boolean): Promise<void> {
	io.track('Validating delta', () => delta.validate(upgrade.delta));

	console.log('Applying delta.');
	await delta.apply(upgrade.delta, dryRun);

	if (dryRun) io.warn('--dry-run: No changes were applied.');
	else setUpgradeInfo(upgrade.info);
}

export interface CheckOptions extends OpOptions {
	/** Whether to throw an error instead of emitting a warning on most column issues */
	strict?: boolean;

	/**
	 * Memoized introspection table metadata.
	 * @internal @hidden
	 */
	_metadata?: kysely.TableMetadata[];

	/**
	 * Whether to check for extra columns.
	 */
	extra?: boolean;
}

/** Postgres' internal names for type aliases, and whether the type implies a default */
const toIntrospected: Record<string, [string, hasDefault?: boolean]> = {
	boolean: ['bool'],
	smallint: ['int2'],
	integer: ['int4'],
	serial: ['int4', true],
	bigint: ['int8'],
	bigserial: ['int8', true],
	real: ['float4'],
	'double precision': ['float8'],
	decimal: ['numeric'],
	char: ['bpchar'],
};

/**
 * Checks that a table has the expected column types, nullability, and default values.
 */
export async function checkTableTypes(
	tableName: keyof Schema & string,
	types: schema.Table,
	opt: CheckOptions,
	tableMetadata?: kysely.TableMetadata[]
): Promise<void> {
	using _ = io.start(`Checking table ${tableName}`);
	tableMetadata ||= await database.introspection.getTables();
	const table = tableMetadata.find(t => (t.schema == 'public' ? t.name : `${t.schema}.${t.name}`) === tableName);
	if (!table) throw 'missing.';

	const columns = Object.fromEntries(table.columns.map(c => [c.name, c]));
	const _types = Object.entries(types.columns) as Entries<typeof types.columns>;

	for (const [i, [key, { type: rawType, required = false, default: _default }]] of _types.entries()) {
		const col = columns[key];
		const isArray = /\[\d*\]$/.test(rawType);
		let type = rawType.replace(/\[\d*\]$/, '').replace(/\(.*\)$/, '');
		let hasDefault = _default !== undefined;
		if (type in toIntrospected) {
			const [newType, _hasDefault] = toIntrospected[type];
			type = newType;
			if (typeof _hasDefault === 'boolean') hasDefault = _hasDefault;
		}
		if (isArray) type = '_' + type;
		try {
			if (!col) throw 'missing.';
			if (col.dataType != type) throw `incorrect type "${col.dataType}", expected ${type} (${rawType})`;
			if (col.isNullable != !required) throw required ? 'nullable' : 'not nullable';
			if (col.hasDefaultValue != hasDefault) throw hasDefault ? 'missing default' : 'has default';
		} catch (e: any) {
			if (opt.strict) throw `${tableName}.${key}: ${e}`;
			io.warn(`${tableName}.${key}: ${e}`);
		}
		delete columns[key];
		io.progress(i + 1, _types.length, key);
	}

	if (!opt.extra) return;

	using _2 = io.start('Checking for extra columns in ' + tableName);
	const unchecked = Object.keys(columns)
		.map(c => `${tableName}.${c}`)
		.join(', ');
	if (!unchecked.length) io.done();
	else if (opt.strict) throw unchecked;
	else io.warn(unchecked);
}

/**
 * Get the constraints declared by tables that are missing from the database, by table.
 * Tables that do not exist are skipped.
 */
export async function missingConstraints(tables: Record<string, schema.Table>): Promise<Record<string, Record<string, schema.Constraint>>> {
	const { rows } = await sql<{ schemaName: string; tableName: string; name: string | null }>`
		SELECT n.nspname AS "schemaName", c.relname AS "tableName", con.conname AS name
		FROM pg_class c
		JOIN pg_namespace n ON n.oid = c.relnamespace
		LEFT JOIN pg_constraint con ON con.conrelid = c.oid
		WHERE c.relkind = 'r'
	`.execute(database);

	const existing = new Map<string, Set<string>>();
	for (const { schemaName, tableName, name } of rows) {
		const table = schemaName == 'public' ? tableName : `${schemaName}.${tableName}`;
		const names = existing.get(table) ?? new Set();
		if (name) names.add(name);
		existing.set(table, names);
	}

	const missing: Record<string, Record<string, schema.Constraint>> = {};
	for (const [tableName, table] of Object.entries(tables)) {
		const names = existing.get(tableName);
		if (!names) continue;
		for (const [name, constraint] of Object.entries(table.constraints)) {
			if (!names.has(name)) (missing[tableName] ??= {})[name] = constraint;
		}
	}

	return missing;
}

export async function removeExpired(): Promise<void> {
	await database
		.deleteFrom('sessions')
		.where('sessions.expires', '<', sql<Date>`now()`)
		.execute();
	await database
		.deleteFrom('verifications')
		.where('verifications.expires', '<', sql<Date>`now()`)
		.execute();
	await database
		.deleteFrom('push_messages')
		.where('push_messages.expires', '<', sql<Date>`now()`)
		.execute();
}

jobs.define('axium.expired', { every: { hours: 1 }, run: removeExpired });

export async function clean(opt: Partial<OpOptions>): Promise<void> {
	connect();

	await io.track('Removing expired sessions, verifications, and push messages', removeExpired());

	for (const plugin of plugins.values()) {
		if (!plugin._hooks?.clean) continue;
		io.log(styleText('whiteBright', 'Running plugin: '), plugin.name);
		await plugin._hooks?.clean(opt);
	}
}

export function rotatePassword() {
	const password = io.track('Generating new password', () => randomBytes(32).toBase64());

	io.track('Storing password', () => secrets.set('db.password', password));
	configManager.set('db.password', password);

	_sql(`ALTER USER axium WITH ENCRYPTED PASSWORD '${password}'`, 'Updating database user password');
	io.info('Restart Axium for the new password to take effect.');
}
