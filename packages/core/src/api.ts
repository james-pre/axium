import type { Add, Tuple } from 'utilium';
import * as z from 'zod';
import { AccessControl, AccessControlUpdate, AccessTarget } from './access.js';
import { AuditEvent, AuditFilter, Severity } from './audit.js';
import { AuthInfo, NewSessionResponse, Session, SessionUpdate, Verification, VerificationInternal } from './auth.js';
import { Feature, Values as FeatureValues } from './features.js';
import { PushRegistration, PushRegistrationInit, PushSubscriptionInit } from './notifications.js';
import { PackageVersionInfo } from './packages.js';
import {
	Passkey,
	PasskeyAuthOptions,
	PasskeyAuthResponse,
	PasskeyChangeable,
	PasskeyCreationOptions,
	PasskeyLogin,
	PasskeyRegistration,
} from './passkeys.js';
import { PluginInAPI, PluginUpdate } from './plugins.js';
import type { RequestMethod } from './requests.js';
import { SecretInfo } from './schemas.js';
import {
	LogoutSessions,
	SessionChangeable,
	User,
	UserAdminChange,
	UserAuthOptions,
	UserChangeable,
	UserPublic,
	UserRegistration,
	UserRegistrationInit,
} from './user.js';

export const AdminSummary = z.object({
	users: z.coerce.bigint().nonnegative(),
	passkeys: z.coerce.bigint().nonnegative(),
	sessions: z.coerce.bigint().nonnegative(),
	auditEvents: z.tuple(
		Array(Severity.Debug + 1).fill(z.coerce.bigint().nonnegative()) as Tuple<z.ZodCoercedBigInt, Add<typeof Severity.Debug, 1>>
	),
	configFiles: z.int().nonnegative(),
	plugins: z.int().nonnegative(),
	versions: z.object({
		core: z.string(),
		client: z.string(),
		server: z.string(),
	}),
});

export const ServerConfigInfo = z.object({
	/** The content of each loaded config file, keyed by path */
	files: z.record(z.string(), z.any()),
	/** The active config */
	config: z.record(z.string(), z.unknown()),
	secrets: z.record(z.string(), SecretInfo),
});
export interface ServerConfigInfo extends z.infer<typeof ServerConfigInfo> {}

export const ServerConfigUpdate = z.object({
	/** New values keyed by dot-separated path, where null removes an optional value that can't be null */
	changes: z.record(z.string(), z.unknown()),
});
export interface ServerConfigUpdate extends z.infer<typeof ServerConfigUpdate> {}

const SyncIndex = z.coerce.bigint().nonnegative();

/** Only sync objects of these types */
export const SyncTypes = z.string().array().min(1).optional();

export const SyncOptions = z.object({
	since: SyncIndex.default(0n),
	types: SyncTypes,
});
export interface SyncOptions extends z.infer<typeof SyncOptions> {}

export const SyncInitOptions = z.object({
	types: SyncTypes,
});
export interface SyncInitOptions extends z.infer<typeof SyncInitOptions> {}

export const SyncDiffObject = z.looseObject({ $type: z.string(), id: z.uuid() });
export interface SyncDiffObject extends z.infer<typeof SyncDiffObject> {}

export const SyncDiff = z.object({
	deleted: z.uuid().array(),
	created: SyncDiffObject.array(),
	updated: SyncDiffObject.array(),
	index: SyncIndex,
});
export interface SyncDiff extends z.infer<typeof SyncDiff> {}

export const SyncState = z.object({
	objects: SyncDiffObject.array(),
	index: SyncIndex,
});
export interface SyncState extends z.infer<typeof SyncState> {}

export const InstanceMetadata = z.object({
	name: z.string(),
	// Administrator-only info. Also included in debug mode.
	versions: PackageVersionInfo.array().optional(),
	routes: z.record(z.string(), z.object({ params: z.record(z.string(), z.string().nullable()), methods: z.string().array() })).optional(),
});
export interface InstanceMetadata extends z.infer<typeof InstanceMetadata> {}

/**
 * Schemas for all API endpoints
 * @internal
 */
const _API = {
	metadata: {
		GET: InstanceMetadata,
	},
	features: {
		GET: Feature.array(),
		POST: [FeatureValues, FeatureValues],
	},
	sync: {
		GET: [SyncOptions, SyncDiff],
	},
	'sync/metadata': {
		GET: z.object({ index: SyncIndex }),
	},
	'sync/init': {
		GET: [SyncInitOptions, SyncState],
	},
	session: {
		GET: z.object({ ...Session.shape, user: User }),
		POST: [SessionUpdate, z.object({ ...Session.shape, user: User })],
		DELETE: Session,
	},
	'session/push': {
		PUT: [PushSubscriptionInit, z.object({})],
		DELETE: [PushSubscriptionInit.pick({ endpoint: true }), z.object({})],
	},
	'session/push/registrations': {
		GET: PushRegistration.array(),
		PUT: [PushRegistrationInit, PushRegistration],
	},
	'session/push/registrations/:id': {
		DELETE: PushRegistration,
	},
	'session/push/messages': {
		DELETE: [z.object({ ids: z.uuid().array().max(1000) }), z.object({})],
	},
	push: {
		GET: z.object({ publicKey: z.base64url().nullable() }),
	},
	login: {
		OPTIONS: PasskeyAuthOptions,
		POST: [PasskeyLogin, NewSessionResponse],
	},
	register: {
		PUT: [UserRegistrationInit, z.object({ userId: z.uuid(), options: PasskeyCreationOptions })],
		POST: [UserRegistration, NewSessionResponse],
	},
	'users/:id': {
		GET: UserPublic,
		PATCH: [UserChangeable, User],
		DELETE: User,
	},
	'users/discover': {
		POST: [z.string(), UserPublic.array()],
	},
	'users/:id/full': {
		GET: z.object({ ...User.shape, sessions: Session.array() }),
	},
	'users/:id/auth': {
		OPTIONS: AuthInfo,
		PUT: [UserAuthOptions, PasskeyAuthOptions],
		POST: [PasskeyAuthResponse, NewSessionResponse],
	},
	'users/:id/sessions': {
		GET: Session.array(),
		PATCH: [SessionChangeable, Session],
		DELETE: [LogoutSessions, Session.array()],
	},
	'users/:id/passkeys': {
		OPTIONS: PasskeyCreationOptions,
		GET: Passkey.array(),
		PUT: [PasskeyRegistration, Passkey],
	},
	'users/:id/verify/email': {
		GET: Verification,
		POST: [z.object({ token: z.string() }), z.object({})],
	},
	'users/:id/verify/login': {
		POST: [z.object({ token: z.string() }), NewSessionResponse],
	},
	'users/:id/preferences/:appId': {
		GET: z.record(z.string(), z.any()),
		POST: [z.record(z.string(), z.any()), z.record(z.string(), z.any())],
		DELETE: z.record(z.string(), z.any()),
	},
	'users/:id/features': {
		GET: Feature.array(),
		POST: [FeatureValues, FeatureValues],
	},
	'passkeys/:id': {
		GET: Passkey,
		PATCH: [PasskeyChangeable, Passkey],
		DELETE: Passkey,
	},
	user_id: {
		POST: [z.object({ using: z.literal(['email', 'username']), value: z.string() }), z.object({ id: z.uuid() })],
	},
	'acl/:itemType/:itemId': {
		GET: AccessControl.array(),
		PATCH: [AccessControlUpdate, AccessControl],
		PUT: [AccessTarget, AccessControl],
		DELETE: [AccessTarget, AccessControl],
	},
	'admin/summary': {
		GET: AdminSummary,
	},
	'admin/users': {
		GET: User.array(),
		PATCH: [UserAdminChange, User],
		PUT: [UserRegistrationInit, z.object({ user: User, verification: VerificationInternal })],
	},
	'admin/config': {
		GET: ServerConfigInfo,
		PATCH: [ServerConfigUpdate, ServerConfigInfo],
	},
	'admin/plugins': {
		GET: PluginInAPI.array(),
		POST: [PluginUpdate, PluginInAPI],
	},
	'admin/audit/events': {
		OPTIONS: z.object({ name: z.string().array(), source: z.string().array(), tags: z.string().array() }).or(z.literal(false)),
		GET: [AuditFilter, AuditEvent.array()],
	},
	'admin/audit/:eventId': {
		GET: AuditEvent,
	},
} as const satisfies Record<string, { [K in RequestMethod]?: z.ZodType | [z.ZodType, z.ZodType] }>;

type _API = typeof _API;
export interface $API extends _API {}
// oxlint-disable-next-line typescript/no-unnecessary-type-assertion
export const $API = _API as $API;

export type APIValues = {
	[Endpoint in keyof $API]: {
		[Method in keyof $API[Endpoint]]: $API[Endpoint][Method] extends readonly [
			infer Body extends z.ZodType,
			infer Result extends z.ZodType,
		]
			? [z.input<Body>, z.infer<Result>]
			: $API[Endpoint][Method] extends z.ZodType
				? z.infer<$API[Endpoint][Method]>
				: never;
	};
};

export type Endpoint = keyof $API;

export type APIFunction<Method extends RequestMethod & keyof $API[E], E extends Endpoint> = Method extends keyof APIValues[E]
	? APIValues[E][Method] extends [infer Body, infer Result]
		? (body: Body) => Promise<Result>
		: () => APIValues[E][Method]
	: unknown;

export type RequestBody<Method extends RequestMethod & keyof $API[E], E extends Endpoint> = Method extends keyof APIValues[E]
	? APIValues[E][Method] extends [infer Body, unknown]
		? Body
		: any
	: unknown;

export type Result<Method extends RequestMethod & keyof APIValues[E], E extends Endpoint> = APIValues[E][Method] extends [unknown, infer R]
	? R
	: APIValues[E][Method];

export type AsyncResult<Method extends RequestMethod & keyof APIValues[E], E extends Endpoint> = Promise<Result<Method, E>>;

export type APIParameters<S extends string> = S extends `${string}/:${infer Right}` ? [string, ...APIParameters<Right>] : [];
