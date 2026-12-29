import type { AndroidApp, Passkey, Session, UserInternal, VerificationInternal, VerificationRole } from '@axium/core';
import { apps, checkACL, controlMatchesUser } from '@axium/core';
import { plugins } from '@axium/core/plugins';
import type { PasskeyRegistration } from '@axium/core/passkeys';
import { verifyRegistrationResponse, type VerifiedRegistrationResponse } from '@simplewebauthn/server';
import { decodeAttestationObject } from '@simplewebauthn/server/helpers';
import type { AliasedRawBuilder, ExpressionBuilder, Insertable, Kysely, SelectQueryBuilder } from 'kysely';
import { NoResultError, sql } from 'kysely';
import * as io from 'ioium';
import { randomBytes, randomUUID } from 'node:crypto';
import { omit, type WithRequired } from 'utilium';
import type * as z from 'zod';
import $pkg from '../package.json' with { type: 'json' };
import * as acl from './acl.js';
import { audit } from './audit.js';
import config from './config.js';
import { database as db, userFromId, type Schema } from './db/index.js';
import { error, getToken, isResponseError, withError } from './requests.js';

export async function getUser(id: string): Promise<UserInternal> {
	return await db.selectFrom('users').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
}

export async function updateUser({ id, ...user }: WithRequired<Insertable<Schema['users']>, 'id'>): Promise<UserInternal> {
	const query = db.updateTable('users').set(user).where('id', '=', id);
	return await query.returningAll().executeTakeFirstOrThrow();
}

/** Deletes a user along with what plugins keep for them outside of the database. */
export async function deleteUser(id: string): Promise<UserInternal> {
	for (const plugin of plugins.values()) await plugin._hooks?.deleteUser?.(id);
	return await db.deleteFrom('users').where('id', '=', id).returningAll().executeTakeFirstOrThrow();
}

export interface SessionInternal extends Session {
	token: string;
}

const in10minutes = () => new Date(Date.now() + 600000);

/** When a non-elevated session created at `created` should expire if it is extended now */
function sessionExpiry(created: Date): Date {
	const { autoextend, max_age } = config.auth.sessions;
	const idle = Date.now() + autoextend.max_idle.total('milliseconds');
	if (!max_age) return new Date(idle);
	return new Date(Math.min(idle, created.getTime() + max_age.total('milliseconds')));
}

export async function createSession(userId: string, name: string | null, elevated: boolean = false) {
	const created = new Date();
	const session: SessionInternal = {
		id: randomUUID(),
		userId,
		name,
		token: randomBytes(64).toBase64({ alphabet: 'base64url', omitPadding: true }),
		expires: elevated ? in10minutes() : sessionExpiry(created),
		elevated,
		created,
	};
	await db.insertInto('sessions').values(session).execute();
	await audit('new_session', userId, { id: session.id });
	return session;
}

export interface SessionAndUser extends SessionInternal {
	user: UserInternal;
}

/** Finds a valid session, failing with status 503 instead of `NoResultError` when the database can't be used. */
export async function getSessionAndUser(token: string): Promise<SessionAndUser> {
	const result = await db
		.selectFrom('sessions')
		.selectAll()
		.select(userFromId)
		.where('sessions.token', '=', token)
		.where('sessions.expires', '>', new Date())
		.executeTakeFirstOrThrow()
		.catch(cause => {
			if (cause instanceof NoResultError) throw cause;
			io.error('Could not check a session:', io.errorText(cause));
			error(503, 'The session could not be checked, try again later');
		});

	if (!result.user) throw new Error('Session references non-existing user');
	return result;
}

export async function getSession(sessionId: string): Promise<SessionInternal> {
	return await db
		.selectFrom('sessions')
		.selectAll()
		.where('id', '=', sessionId)
		.where('sessions.expires', '>', new Date())
		.executeTakeFirstOrThrow();
}

/** Sessions extended while handling a request, whose cookies need to be refreshed */
export const extendedSessions = new WeakMap<Request, SessionInternal>();

/** Pushes back the expiry of a session that `request` is using. */
export async function extendSession(request: Request, session: SessionInternal): Promise<void> {
	const { autoextend } = config.auth.sessions;
	if (session.elevated || !autoextend.enabled) return;

	const expires = sessionExpiry(session.created);
	if (expires.getTime() - session.expires.getTime() < autoextend.interval.total('milliseconds')) return;

	await db.updateTable('sessions').set({ expires }).where('id', '=', session.id).execute();
	session.expires = expires;
	extendedSessions.set(request, session);
}

/** Sessions of requests the server makes on a user's behalf, which have no token */
const delegated = new WeakMap<Request, SessionAndUser>();

/**
 * Authenticates a request the server made itself as `session`.
 * Such requests are refused by routes that need an elevated session.
 * @internal
 */
export function delegate(request: Request, session: SessionAndUser): void {
	delegated.set(request, session);
}

export async function requireSession(request: Request, sensitive: boolean = false): Promise<SessionAndUser> {
	const delegatedSession = delegated.get(request);
	if (delegatedSession && sensitive) error(403, 'This action needs an elevated session');
	if (delegatedSession?.user.isSuspended) error(403, 'User is suspended');
	if (delegatedSession) return delegatedSession;

	const token = getToken(request, sensitive);

	if (!token) error(401, 'Missing session (you are not logged in)');

	const session = await getSessionAndUser(token).catch(withError('Invalid or expired session', 401));

	if (session.user.isSuspended) error(403, 'User is suspended');

	await extendSession(request, session);

	return session;
}

/** Saves the time zone a session's device reported, which also becomes the user's home time zone if they have none */
export async function setTimeZone(session: SessionAndUser, timezone: string): Promise<void> {
	if (timezone == session.timezone) return;

	await db.updateTable('sessions').set({ timezone }).where('id', '=', session.id).execute();
	session.timezone = timezone;

	if (session.user.preferences.time_zone) return;

	await db
		.updateTable('users')
		.set({ preferences: sql`preferences || jsonb_build_object('time_zone', ${timezone}::text)` })
		.where('id', '=', session.userId)
		.where(sql<boolean>`preferences->>'time_zone' IS NULL`)
		.execute();
	session.user.preferences.time_zone = timezone;
}

export async function getSessions(userId: string): Promise<SessionInternal[]> {
	return await db.selectFrom('sessions').selectAll().where('userId', '=', userId).where('sessions.expires', '>', new Date()).execute();
}

/**
 * Create a verification
 * @param expires How long the token should be valid for in minutes
 */
export async function createVerification(
	this: Kysely<Schema> | void,
	role: VerificationRole,
	userId: string,
	expiresAfter: Temporal.DurationLike = config.verifications.timeout
): Promise<VerificationInternal> {
	const token = randomBytes(64).toBase64({ alphabet: 'base64url', omitPadding: true });
	const expires = new Date(Temporal.Now.instant().add(expiresAfter).epochMilliseconds);
	const verification: VerificationInternal = { userId, token, expires, role };
	await (this || db).insertInto('verifications').values(verification).executeTakeFirstOrThrow();
	return verification;
}

export async function useVerification(role: VerificationRole, userId: string, token: string): Promise<VerificationInternal | undefined> {
	const query = db
		.deleteFrom('verifications')
		.where('verifications.token', '=', token)
		.where('verifications.userId', '=', userId)
		.where('verifications.role', '=', role)
		.where('verifications.expires', '>', sql<Date>`now()`);
	return await query.returningAll().executeTakeFirst();
}

export function androidApps(): Readonly<AndroidApp>[] {
	const trusted = new Map<string, Set<string>>();

	for (const app of [$pkg.axium.android, ...apps.values().map(app => app.android), ...config.auth.android_apps]) {
		if (!app) continue;
		const fingerprints = trusted.getOrInsertComputed(app.package, () => new Set());
		for (const fingerprint of app.fingerprints) fingerprints.add(fingerprint);
	}

	return trusted
		.entries()
		.map(([name, fingerprints]) => ({ package: name, fingerprints: [...fingerprints] }))
		.toArray();
}

/** Origins that WebAuthn responses are accepted from */
export function webAuthnOrigins(): string[] {
	const fingerprints = new Set(androidApps().flatMap(app => app.fingerprints));
	return [
		config.origin,
		...fingerprints
			.values()
			.map(
				fingerprint =>
					'android:apk-key-hash:' +
					Uint8Array.fromHex(fingerprint.replaceAll(':', '')).toBase64({ alphabet: 'base64url', omitPadding: true })
			),
	];
}

/** Verifies a new passkey, only accepting the attestation that clients may send when `none` is requested. */
export async function verifyPasskeyRegistration(
	response: z.infer<typeof PasskeyRegistration>,
	expectedChallenge: string
): Promise<VerifiedRegistrationResponse> {
	const attestation = decodeAttestationObject(Uint8Array.fromBase64(response.response.attestationObject, { alphabet: 'base64url' }));
	const format = attestation.get('fmt');
	const isSelfAttestation = format == 'packed' && !attestation.get('attStmt').get('x5c');
	if (format != 'none' && !isSelfAttestation) throw new Error('Unexpected attestation: ' + format);

	return await verifyRegistrationResponse({
		response,
		expectedChallenge,
		expectedOrigin: webAuthnOrigins(),
		expectedRPID: config.auth.rp_id,
		requireUserVerification: false,
	});
}

export interface PasskeyInternal extends Passkey {
	publicKey: Uint8Array<ArrayBuffer>;
	counter: number;
}

export async function getPasskey(id: string): Promise<PasskeyInternal> {
	return await db.selectFrom('passkeys').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
}

export async function createPasskey(passkey: Omit<PasskeyInternal, 'createdAt'>): Promise<PasskeyInternal> {
	const result = await db.insertInto('passkeys').values(passkey).returningAll().executeTakeFirstOrThrow();
	return result;
}

export async function getPasskeysByUserId(userId: string): Promise<PasskeyInternal[]> {
	return await db.selectFrom('passkeys').selectAll().where('userId', '=', userId).execute();
}

export interface UserAuthResult extends SessionAndUser {
	/** The user authenticating the request. */
	accessor: UserInternal;
}

export async function checkAuthForUser(request: Request, userId: string, sensitive: boolean = false): Promise<UserAuthResult> {
	const session = await requireSession(request, sensitive);

	if (session.userId !== userId) {
		if (!session.user?.isAdmin) error(403, 'User ID mismatch');

		// Admins are allowed to manage other users.
		const accessor = session.user;
		session.user = await getUser(userId).catch(withError('Target user not found', 404));

		return Object.assign(session, { accessor });
	}

	if (!session.elevated && sensitive) error(403, 'This token can not be used for sensitive actions');

	return Object.assign(session, { accessor: session.user });
}

export interface ItemAuthResult<TB extends acl.TargetName> {
	fromACL: boolean;
	item: acl.WithACL<TB>;
	user?: UserInternal;
	session?: SessionInternal;
}

export async function authSessionForItem<const TB extends keyof Schema & acl.TargetName>(
	itemType: TB,
	itemId: string,
	permissions: Partial<acl.PermissionsFor<`acl.${TB}`>>,
	session?: SessionAndUser | null,
	recursive: boolean = false
): Promise<ItemAuthResult<TB>> {
	const { userId, user } = session ?? {};

	// Note: we need to do casting because of TS limitations with generics
	const item = (await db
		.selectFrom<acl.TargetName>(itemType)
		.selectAll()
		.select(acl.from(itemType) as (eb: ExpressionBuilder<Schema, any>) => AliasedRawBuilder<acl.Result<`acl.${TB}`>[], 'acl'>)
		.where('id', '=', itemId)
		.where(acl.filterTarget(itemType))
		.executeTakeFirstOrThrow()
		.catch(e => {
			if (e.constructor.name == 'NoResultError' || e.message.includes('no rows')) error(404, 'Not found');
			throw e;
		})) as acl.WithACL<TB>;

	const result: ItemAuthResult<TB> = {
		session: session ? omit(session, 'user') : undefined,
		item,
		user,
		fromACL: false,
	};

	if (user?.isSuspended) error(403, 'User is suspended');

	if (userId == item.userId) return result;

	result.fromACL = true;

	interface DB_QC extends Schema {
		parents: Record<string, any>;
		$implicit$: acl.DBAccessControllable;
	}

	interface DB_Union extends Schema {
		parents: Record<string, any>;
		item: acl.DBAccessControllable;
		p: Record<string, any>;
	}

	const controls = recursive
		? await db
				.withRecursive('parents', qc =>
					(qc.selectFrom<acl.TargetName>(itemType) as SelectQueryBuilder<DB_QC, '$implicit$', any>)
						.select(['id', 'parentId'])
						.$castTo<acl.DBAccessControllable>()
						.select(acl.from<TB, '$implicit$', DB_QC>(itemType))
						.select(eb => eb.lit(0).as('depth'))
						.where('id', '=', itemId)
						.unionAll(
							(qc.selectFrom(`${itemType} as item`) as SelectQueryBuilder<DB_Union, acl.TargetName | 'item', any>)
								.select(['item.id', 'item.parentId'])
								.innerJoin('parents as p', 'item.id', 'p.parentId')
								.select(acl.from<TB, 'item', DB_Union>(itemType, { alias: 'item', filterByUser: user }))
								.select(eb => eb(eb.ref('p.depth'), '+', eb.lit(1)).as('depth'))
						)
				)
				.selectFrom('parents')
				.select('acl')
				.execute()
				.then(parents => parents.flatMap(p => p.acl))
				.catch(e => {
					if (!(e instanceof Error)) throw e;
					switch (e.message) {
						case 'column "parentId" does not exist':
							error(500, `${itemType} does not support recursive ACLs`);
						default:
							throw e;
					}
				})
		: item.acl;

	const matching = controls.filter(c => controlMatchesUser(c, user));

	if (!matching.length)
		if (!session || !user) error(401, 'Item is not public (are you logged in?)');
		else error(403, 'Item is not shared with you');

	const missing = Array.from(checkACL(matching, permissions as any));
	if (missing.length) error(403, 'Missing permissions: ' + missing.join(', '));

	return result;
}

/**
 * Authenticate a request against an "item" which has an ACL table.
 * This will fetch the item, ACLs, users, and the authenticating session.
 */
export async function authRequestForItem<const TB extends acl.TargetName>(
	request: Request,
	itemType: TB,
	itemId: string,
	permissions: Partial<acl.PermissionsFor<`acl.${TB}`>>,
	recursive: boolean = false
): Promise<ItemAuthResult<TB>> {
	let session: SessionAndUser | null = delegated.get(request) ?? null;

	if (!session) {
		const token = getToken(request, false);
		session = token
			? await getSessionAndUser(token).catch(cause => {
					if (isResponseError(cause)) throw cause;
					return null;
				})
			: null;
	}

	return await authSessionForItem(itemType, itemId, permissions, session, recursive);
}
