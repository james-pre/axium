import { AndroidApp, SecretStore } from '@axium/core';
import type { Severity } from '@axium/core/audit';
import ByteSize from '@james-pre/byte-size';
import byteSize from '@james-pre/byte-size/zod';
import * as locales from '@james-pre/locales';
import * as zt from '@james-pre/zod-temporal';
import { levelText } from 'logzen/levels.js';
import * as z from 'zod';
import * as cfg from './config_types.js';

/* This is also used in the browser, so it can't use Node.js APIs. */

export const systemDir = '/etc/axium';

const env: Record<string, string | undefined> = globalThis.process?.env ?? {};

const audit_severity_levels = ['emergency', 'alert', 'critical', 'error', 'warning', 'notice', 'info', 'debug'] satisfies Lowercase<
	keyof typeof Severity
>[];

export const ImageUploadConfig = z.object({
	/** Whether images can be uploaded */
	enabled: cfg.bool,
	/** Max image size */
	max_size: byteSize().strict().nullish().register(locales.zod, { placeholder: 'generic.no_limit' }),
	/** Max dimensions on a side. Set to zero for no limit */
	max_length: z.coerce.number().int().min(0),
});
export interface ImageUploadConfig extends z.infer<typeof ImageUploadConfig> {}

export const MxConfig = z.object({
	host: z.string().default(''),
	port: cfg.port,
	auth: z
		.object({
			user: z.string().default(''),
			pass: z.string().register(locales.zod, { secret: true }),
		})
		.optional(),
	secure: cfg.bool,
});
export interface MxConfig extends z.infer<typeof MxConfig> {}

export const ServerConfig = z
	.looseObject({
		/** Whether /api/admin is enabled */
		admin_api: cfg.bool.default(true).register(locales.zod, { danger: true }),
		allow_new_users: cfg.bool.default(true),
		audit: z.looseObject({
			allow_raw: cfg.bool.default(false),
			/** How many days to keep events in the audit log */
			retention: z.coerce.number().min(0).default(30),
			/** Minimum severity level. Less severe events will be ignored. */
			min_severity: z.literal(audit_severity_levels).default('notice'),
			/** Users who cause events at least this severe are suspended */
			auto_suspend: z.literal(audit_severity_levels).default('critical').register(locales.zod, { danger: true }),
			/** Events at least this severe send a push notification to admins */
			notify: z.literal(audit_severity_levels).default('error'),
		}),
		auth: z.looseObject({
			/** Android apps trusted to sign in with passkeys, in addition to the official ones */
			android_apps: AndroidApp.array().default([]),
			passkey_probation: zt.duration().prefault({ minutes: 60 }),
			/** Account recovery */
			recovery: z.looseObject({
				/** Whether account recovery is enabled */
				enabled: cfg.bool.default(true),
				/** Whether accounts can be recovered using an email */
				email: cfg.bool.default(true),
			}),
			rp_id: z.string().default('test.localhost').register(locales.zod, { danger: true }),
			sessions: z.looseObject({
				/** Extends sessions as they are used, so a session only ends after going unused for `max_idle` */
				autoextend: z.looseObject({
					enabled: cfg.bool.default(true),
					/** The least a session is extended by, so frequent use does not update it on every request */
					interval: zt.duration().gt({ seconds: 0 }).prefault({ days: 1 }),
					/** How long a session lasts after it was created or last extended */
					max_idle: zt.duration().gt({ seconds: 0 }).prefault({ days: 30 }),
				}),
				/** The longest a session can last after it was created */
				max_age: zt.duration().gt({ seconds: 0 }).optional(),
			}),
			secure_cookies: cfg.bool.default(true),
			/** Whether only the `Authorization` header can be used to authenticate requests. */
			header_only: cfg.bool.default(false),
		}),
		db: z
			.looseObject({
				host: z.string().default(env.PGHOST || 'localhost'),
				port: cfg.port.default(env.PGPORT && Number.isSafeInteger(parseInt(env.PGPORT)) ? parseInt(env.PGPORT) : 5432),
				password: z
					.string()
					.default(env.PGPASSWORD || '')
					.register(locales.zod, { secret: true }),
				user: z.string().default(env.PGUSER || 'axium'),
				database: z.string().default(env.PGDATABASE || 'axium'),
			})
			.register(locales.zod, { danger: true, help: 'server_config.db.help' }),
		debug: cfg.bool.default(z.stringbool().safeParse(env.AXIUM_DEBUG).data || false),
		/** Whether to show a default home page for debugging */
		debug_home: cfg.bool.default(false),
		email: z.object({
			enabled: cfg.bool.default(true),
			/** SMTP relay. If no host is set, mail is delivered directly to the recipient's MX. */
			relay: MxConfig.default({
				host: '',
				port: 587,
				auth: { user: '', pass: '' },
				secure: false,
			}),
			dkim: z.object({
				selector: z.string().default('axium'),
				/** Path to the DKIM private key. Generate one with `axium dkim-keygen`. */
				key_file: z.string().default(`${systemDir}/dkim_key.pem`),
			}),
		}),
		/** The name of this Axium instance. Note this is public-facing. */
		name: z.string().default('Axium'),
		log: z.looseObject({
			level: z.enum(levelText).default('info'),
			console: cfg.bool.default(true),
		}),
		origin: z.url().default('https://localhost').register(locales.zod, { danger: true }),
		push: z.looseObject({
			/** Path to the VAPID private key. Generate one with `axium push-keygen`. */
			key_file: z.string().default(`${systemDir}/push_key.pem`),
			/** Contact for push services, as a `mailto:` or `https:` URL. Defaults to the origin. */
			subject: z.string().optional(),
			/** How often idle relay streams send a keepalive */
			keepalive: zt.duration().gt({ seconds: 0 }).prefault({ minutes: 5 }),
			/** The longest this server keeps relayed messages that have not been delivered */
			max_ttl: zt.duration().gt({ seconds: 0 }).prefault({ days: 7 }),
		}),
		/** The largest request body */
		request_size_limit: byteSize().min('1 KiB').nullish().register(locales.zod, { danger: true, placeholder: 'generic.no_limit' }),
		/** Where new secrets are stored. Defaults to `systemd` when the system was booted with systemd, otherwise `file`. Overridden by `AXIUM_SECRET_STORE`. */
		secret_store: SecretStore.optional(),
		/** Who can use the user discovery API. For example, setting to `admin` means regular users need to type a full email in the ACL dialog and won't be shown results */
		user_discovery: z
			.literal(['disabled', 'admin', 'user', 'public'])
			.default('user')
			.register(locales.zod, { prefix: 'server_config.user_discovery_options' }),
		/** Configuration for user profile pictures */
		user_pfp: ImageUploadConfig.loose().default({
			enabled: true,
			max_size: ByteSize.from('500 KiB'),
			max_length: 750,
		}),
		verifications: z.looseObject({
			timeout: zt.duration().gt({ seconds: 0 }).prefault({ hours: 1 }),
		}),
		web: z
			.looseObject({
				disable_cache: cfg.bool.default(false),
				port: cfg.port.default(443),
				prefix: z.string().default(''),
				routes: z.string().default('routes'),
				secure: cfg.bool.default(true),
				ssl_key: z.string().default(`${systemDir}/ssl_key.pem`),
				ssl_cert: z.string().default(`${systemDir}/ssl_cert.pem`),
				build: z.string().default('../build/handler.js'),
			})
			.register(locales.zod, { help: 'server_config.applied_after_restart' }),
		plugins: z.string().array().default([]).register(locales.zod, { danger: true }),
	})
	.register(locales.zod, { prefix: 'server_config' });
