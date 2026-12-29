import { Severity, type AuditEvent, type AuditFilter } from '@axium/core/audit';
import type { Insertable, SelectQueryBuilder } from 'kysely';
import { styleText } from 'node:util';
import { capitalize, omit } from 'utilium';
import * as z from 'zod';
import config from './config.js';
import { database, type Schema } from './db/index.js';
import { notify } from './notifications.js';
import * as io from 'ioium/node';

const severityFormat = {
	[Severity.Emergency]: ['bgRedBright', 'white', 'underline'],
	[Severity.Alert]: ['bgRedBright', 'white'],
	[Severity.Critical]: ['bold', 'redBright'],
	[Severity.Error]: 'redBright',
	[Severity.Warning]: 'yellowBright',
	[Severity.Notice]: 'cyanBright',
	[Severity.Info]: [],
	[Severity.Debug]: ['dim'],
} satisfies Record<Severity, Parameters<typeof styleText>[0]>;

export function styleSeverity(sev: Severity, align: boolean = false) {
	const text = align ? Severity[sev].padEnd(9) : Severity[sev];
	return styleText(severityFormat[sev], text.toUpperCase());
}

function output(event: AuditEvent) {
	console.error('[audit]', styleText('dim', io.prettyDate(event.timestamp)), styleSeverity(event.severity), event.name);
}

export interface AuditEventInit extends Insertable<Schema['audit_log']> {}

export async function audit_raw(event: AuditEventInit): Promise<void> {
	if (!config.audit.allow_raw) {
		io.warn('[audit] Ignoring raw event (disabled)');
		return;
	}

	if (event.severity > Severity[capitalize(config.audit.min_severity)]) return;

	const result = await database.insertInto('audit_log').values(event).returningAll().executeTakeFirstOrThrow();
	output(result);
}

export interface $EventTypes {
	user_created: never;
	user_deleted: { admin_session?: string };
	new_session: { id: string };
	logout: { sessions: string[] };
	admin_change: { user: string };
	admin_api: { route: string; session: string };
	response_error: { stack?: string };
	/** Mismatch between the actual size of an upload and the size reported in the header */
	upload_size_mismatch: {
		expected: bigint;
		actual: bigint;
	};
}

export type EventName = keyof $EventTypes;
export type EventExtra<T extends EventName> = $EventTypes[T];

export interface AuditEventConfigInit {
	name: EventName;
	source: string;
	severity: Severity;
	tags: string[];
	/** Schema for the extra data */
	extra?: z.core.$ZodShape;
	noAutoSuspend?: boolean;
}

export interface AuditEventConfig {
	name: EventName;
	source: string;
	severity: Severity;
	tags: string[];
	/** Schema for the extra data */
	extra?: z.ZodObject;
	noAutoSuspend?: boolean;
}

export const events = new Map<EventName, AuditEventConfig>();

export function addEvent(init: AuditEventConfigInit) {
	if (events.has(init.name)) throw io.error(`Can not register multiple events with the same name ("${init.name}")`);
	const config = {
		...init,
		extra: init.extra ? z.object(init.extra) : undefined,
	};
	events.set(init.name, config);
}

async function notifyAdmins(event: AuditEvent): Promise<void> {
	const admins = await database.selectFrom('users').select('id').where('isAdmin', '=', true).execute();

	await notify(
		admins.map(admin => admin.id),
		{
			title: `${Severity[event.severity]}: ${event.name}`,
			body: `${event.source} ${event.tags ? event.tags.map(tag => '#' + tag).join(' ') : ''}`,
			url: `/admin/audit/${event.id}`,
			tag: 'audit:' + event.id,
		}
	);
}

export async function audit<T extends EventName>(eventName: T, userId?: string, extra?: EventExtra<T>) {
	const cfg = events.get(eventName);

	if (!cfg) {
		io.warn('Ignoring audit event with unknown event name: ' + eventName);
		return;
	}

	if (cfg.severity > Severity[capitalize(config.audit.min_severity)]) return;

	try {
		if (cfg.extra) extra = cfg.extra.parse(extra) as EventExtra<T>;
	} catch {
		io.error('Audit event has invalid extra data: ' + eventName);
		return;
	}

	const event = await database
		.insertInto('audit_log')
		.values({ ...omit(cfg, 'extra'), extra, userId })
		.returningAll()
		.executeTakeFirstOrThrow();
	output(event);

	if (event.severity <= Severity[capitalize(config.audit.notify)])
		void notifyAdmins(event).catch(e => io.warn('Could not notify admins of audit event:', io.errorText(e)));

	if (userId && !cfg.noAutoSuspend && event.severity < Severity[capitalize(config.audit.auto_suspend)]) {
		await database
			.updateTable('users')
			.set({ isSuspended: true })
			.where('id', '=', userId)
			.returningAll()
			.executeTakeFirstOrThrow()
			.then(user => console.error('[audit] Auto-suspended user:', user.id, `<${user.email}>`))
			.catch(() => null);
	}
}

export function getEvents(filter: AuditFilter): SelectQueryBuilder<Schema, 'audit_log', AuditEvent> {
	let query = database.selectFrom('audit_log').selectAll().orderBy('timestamp', 'desc');

	if ('user' in filter && !filter.user) query = query.where('userId', 'is', null);
	else if (filter.user) query = query.where('userId', '=', filter.user);
	if (filter.source) query = query.where('source', '=', filter.source);
	if (filter.event) query = query.where('name', '=', filter.event);
	if (filter.tags) query = query.where('tags', '@>', filter.tags);
	if (typeof filter.severity === 'number' && filter.severity >= 0) query = query.where('severity', '<=', filter.severity);
	if (filter.since) query = query.where('timestamp', '>=', new Date(filter.since.epochMilliseconds));
	if (filter.until) query = query.where('timestamp', '<=', new Date(filter.until.epochMilliseconds));

	return query;
}

// Register built-ins

addEvent({ source: '@axium/server', name: 'user_created', severity: Severity.Info, tags: ['user'] });
addEvent({
	source: '@axium/server',
	name: 'user_deleted',
	severity: Severity.Info,
	tags: ['user'],
	extra: { admin_session: z.uuid().optional() },
});
addEvent({ source: '@axium/server', name: 'new_session', severity: Severity.Info, tags: ['user'], extra: { id: z.string() } });
addEvent({ source: '@axium/server', name: 'logout', severity: Severity.Info, tags: ['user'], extra: { sessions: z.array(z.string()) } });
addEvent({
	source: '@axium/server',
	name: 'admin_change',
	severity: Severity.Notice,
	tags: ['cli'],
	extra: { user: z.string() },
});
addEvent({
	source: '@axium/server',
	name: 'admin_api',
	severity: Severity.Debug,
	tags: ['auth'],
	extra: { route: z.string(), session: z.string() },
});
addEvent({
	source: '@axium/server',
	name: 'response_error',
	severity: Severity.Error,
	tags: [],
	extra: { stack: z.string().optional() },
});

addEvent({
	source: '@axium/server',
	name: 'upload_size_mismatch',
	severity: Severity.Warning,
	tags: [],
	extra: { expected: z.coerce.bigint(), actual: z.coerce.bigint() },
});
