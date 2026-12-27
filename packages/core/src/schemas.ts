import * as locales from '@james-pre/locales';
import * as zt from '@james-pre/zod-temporal';
import * as z from 'zod';

z.config({ customError: zt.customError });

/**
 * Can narrow using `.def.format`
 */
export type ZodSpecificStringFormat =
	| z.ZodGUID
	| z.ZodUUID
	| z.ZodEmail
	| z.ZodURL
	| z.ZodEmoji
	| z.ZodNanoID
	| z.ZodCUID
	| z.ZodCUID2
	| z.ZodULID
	| z.ZodXID
	| z.ZodKSUID
	| z.ZodIPv4
	| z.ZodIPv6
	| z.ZodCIDRv4
	| z.ZodCIDRv6
	| z.ZodBase64
	| z.ZodBase64URL
	| z.ZodE164
	| z.ZodJWT
	| z.ZodCustomStringFormat<'hostname' | 'hex' | `${z.util.HashAlgorithm}_${z.util.HashEncoding}`>;

export type ZodTemporalSchema = zt.ZodTemporal<any, any> | zt.ZodDuration;

export function zIsTemporal(schema: z.core.$ZodType): schema is ZodTemporalSchema {
	return (schema._zod.def.type as string) == 'temporal';
}

export function zIsFormat<F extends string, S extends ZodSpecificStringFormat>(x: S, format: F): x is S & z.ZodStringFormat<F> {
	return x.def.format === format;
}

/**
 * Used to narrow using `type` and get access to type-specific properties (e.g. `ZodNumber.minValue`)
 */
export type ZodSerializable =
	| ZodSpecificStringFormat
	// generic primitives
	| z._ZodString
	| z._ZodNumber
	| z._ZodBigInt
	| z._ZodBoolean
	| z._ZodDate
	| z.ZodLiteral
	| z.ZodTemplateLiteral
	| z.ZodFile
	| z.ZodEnum
	// collections
	| z.ZodRecord<z.ZodString, any>
	| z.ZodTuple<any[]>
	// wrappers
	| z.ZodNullable<any>
	| z.ZodOptional<any>
	| z.ZodNonOptional<any>
	| z.ZodPrefault<any>
	| z.ZodDefault<any>
	| z.ZodReadonly<any>
	| z.ZodSuccess<any>
	// composites
	| z.ZodArray<any>
	| z.ZodObject<Readonly<Record<string, any>>>
	// misc
	| z.ZodIntersection<any, any>
	| z.ZodUnion<any[]>
	| z.ZodPipe<any, any>;

/**
 * Used to narrow using `type` and get access to type-specific properties (e.g. `ZodNumber.minValue`)
 */
export type ZodSpecificType =
	| ZodSerializable
	// primitives
	| z.ZodSymbol
	| z.ZodNull
	| z.ZodUndefined
	| z.ZodVoid
	| z.ZodNever
	| z.ZodAny
	| z.ZodUnknown
	| z.ZodNaN
	// collections
	| z.ZodMap<ZodSpecificType, ZodSpecificType>
	| z.ZodSet<ZodSpecificType>
	// wrappers
	| z.ZodCatch<any>
	// misc
	| z.ZodTransform
	| z.ZodPromise<ZodSpecificType>
	| z.ZodLazy<any>
	| z.ZodFunction<any, ZodSpecificType>
	| z.ZodCustom;

export function zFunction<T extends z.core.$ZodFunction>(schema: T) {
	return z.custom<Parameters<T['implement']>[0]>((fn: any) => schema.implement(fn));
}

export function zAsyncFunction<T extends z.core.$ZodFunction>(schema: T) {
	return z.custom<Parameters<T['implementAsync']>[0]>((fn: any) => schema.implementAsync(fn));
}

export type InferFromTuple<T extends readonly z.ZodType[]> = T extends readonly [
	infer Head extends z.ZodType,
	...infer Rest extends readonly z.ZodType[],
]
	? [z.infer<Head>, ...InferFromTuple<Rest>]
	: [];

export interface SchemaMetadata {
	/** If set this schema is gated behind the provided feature flag */
	feature?: string;
	/** If set this control is experimental */
	experimental?: boolean;
	/** If set this string is edited with a multi-line text box */
	multiline?: boolean;
	/** If set this control is disabled unless each named sibling field has one of the listed values */
	requires?: Record<string, readonly unknown[]>;
	/** If set this string is kept in the secret store instead of config files and is never sent to clients */
	secret?: boolean;
	/** Translation key of the text shown while the field is empty */
	placeholder?: string;
	/** Translation key of the text explaining the field, which is shown below its label */
	help?: string;
	/** If set this string is hidden while it is entered. Unlike `secret`, it is a normal part of the value */
	password?: boolean;
	/** If set changing this control, or anything in this section, can break or expose the server or account */
	danger?: boolean;
}

/** The schema a modifier wraps */
export function innerSchema(schema: z.ZodType): z.ZodType | undefined {
	const specific = schema as ZodSpecificType;
	switch (specific.type) {
		case 'optional':
		case 'nullable':
		case 'nonoptional':
		case 'default':
		case 'prefault':
		case 'readonly':
		case 'catch':
		case 'success':
			return specific.def.innerType;
		case 'pipe':
			return specific.def.in;
	}
}

export interface SchemaField {
	/** The dot-separated path of the field */
	path: string;
	schema: z.ZodType;
	danger: boolean;
	secret: boolean;
}

/** Every field in values of `schema`, with the fields of nested objects in place of the objects */
export function schemaFields(schema: z.ZodType, path: string = '', danger: boolean = false): SchemaField[] {
	let secret = false;
	let unwrapped = schema as ZodSpecificType;
	for (let next: z.ZodType | undefined = schema; next; next = innerSchema(next)) {
		const info = locales.zod.get(next);
		danger ||= !!info?.danger;
		secret ||= !!info?.secret;
		unwrapped = next as ZodSpecificType;
	}

	if (unwrapped.type != 'object') return [{ path, schema, danger, secret }];

	return Object.entries<z.ZodType>(unwrapped.shape).flatMap(([key, child]) => schemaFields(child, path ? `${path}.${key}` : key, danger));
}

export const SecretStore = z.literal(['systemd', 'file']);
export type SecretStore = z.infer<typeof SecretStore>;

export const SecretInfo = z.object({
	/** The key in secrets files and the name of the systemd credential */
	id: z.string(),
	/** Where the value comes from, or null when it is not set */
	source: SecretStore.nullable(),
	/** Where a new value is stored */
	store: SecretStore,
	/** Whether the value can be replaced through the API */
	editable: z.boolean(),
});
export interface SecretInfo extends z.infer<typeof SecretInfo> {}

declare module '@james-pre/locales' {
	interface ZodInfo extends SchemaMetadata {}
}
