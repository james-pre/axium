import { innerSchema, schemaFields, timeZones, zIsTemporal, type SecretInfo, type ZodPref, type ZodTemporalSchema } from '@axium/core';
import feature from '@axium/core/features';
import type { ByteUnit } from '@james-pre/byte-size';
import { isZodByteSize } from '@james-pre/byte-size/zod';
import * as locales from '@james-pre/locales';
import { text, type ReplacementOptions } from '@james-pre/locales';
import { getByString, setByString } from 'utilium';
import { prettifyError, type z } from 'zod';

/* Schemas */

/** The schema a modifier or composite is rendered as */
function inner(schema: ZodPref): ZodPref | undefined {
	switch (schema.type) {
		case 'union':
			return schema.def.options[0];
		case 'intersection':
			return schema.def.left;
		default:
			return innerSchema(schema as z.ZodType) as ZodPref | undefined;
	}
}

export function unwrap(schema: ZodPref): ZodPref {
	const next = inner(schema);
	return next ? unwrap(next) : schema;
}

/** The outermost translation metadata registered on a schema or the schemas it wraps */
export function infoOf(schema: ZodPref): locales.ZodInfo | undefined {
	const next = inner(schema);
	return locales.zod.get(schema) ?? (next && infoOf(next));
}

export function isAvailable(schema: ZodPref): boolean {
	const flag = infoOf(schema)?.feature;
	if (flag && !feature(flag)) return false;
	const base = unwrap(schema);
	return base.type != 'object' || Object.values<ZodPref>(base.shape).some(isAvailable);
}

export function isSection(schema: ZodPref): boolean {
	const { type } = unwrap(schema);
	return type == 'object' || type == 'record';
}

/** Whether a schema takes up its own part of a form, instead of a line */
function isBlock(schema: ZodPref): boolean {
	const base = unwrap(schema);
	return isSection(base) || (base.type == 'array' && isSection(base.element));
}

/** What the sections and inputs in a form share */
export interface FormContext {
	/** What fields are edited in, which is replaced when the form is reset */
	readonly rootValue: any;
	/** Changes when a field does, since `rootValue` may not be deeply reactive */
	readonly revision: number;
	readonly idPrefix?: string;
	/** Information about secret fields, keyed by path */
	readonly secrets?: Record<string, SecretInfo>;
	/** Whether changes, including to secrets, are kept until the form is saved */
	readonly manual?: boolean;
	/** Has to be called after changing `rootValue` */
	update(this: void): unknown;
}

export const formContext = Symbol('ZodForm');

/* Forms */

export type FormSchema = Extract<ZodPref, { type: 'object' | 'record' }>;

/** A section's `enabled` field, which disables the rest of the section when false */
export function sectionToggle(schema: FormSchema, path: string): ZodPref | undefined {
	if (!path || schema.type != 'object') return;
	const field: ZodPref | undefined = schema.shape.enabled;
	if (field && unwrap(field).type == 'boolean') return field;
}

/** Whether each sibling field named in `requires` has one of the values it lists */
export function meetsRequirements(
	schema: FormSchema,
	value: Record<string, unknown>,
	requires: Record<string, readonly unknown[]>
): boolean {
	if (schema.type != 'object') return true;
	return Object.entries(requires).every(([key, allowed]) => {
		const field: ZodPref | undefined = schema.shape[key];
		return !field || allowed.includes(field.safeParse(value[key]).data);
	});
}

/** The fields a form shows, with sections and lists of sections after the other fields */
export function formEntries(schema: FormSchema, value: Record<string, unknown>, hasToggle: boolean, sort?: boolean): [string, ZodPref][] {
	if (schema.type == 'record') return Object.keys(value).map(key => [key, schema.valueType as ZodPref]);

	const visible = Object.entries<ZodPref>(schema.shape).filter(([key, child]) => !(hasToggle && key == 'enabled') && isAvailable(child));
	if (sort) visible.sort(([a], [b]) => a.localeCompare(b));
	return [...visible.filter(([, child]) => !isBlock(child)), ...visible.filter(([, child]) => isBlock(child))];
}

/** A field's translation metadata, where sections without their own prefix nest under the form's prefix */
export function childInfo(
	schema: FormSchema,
	formInfo: locales.ZodInfo | undefined,
	key: string,
	child: ZodPref
): locales.ZodInfo | undefined {
	const info = infoOf(child);
	if (schema.type == 'record' || !isSection(child) || info?.prefix || !formInfo?.prefix) return info;
	return { ...info, prefix: `${formInfo.prefix}.${key}` };
}

/** Sections are titled by the `$title` key under their prefix, or by their key when it is missing */
export function childLabel(
	schema: FormSchema,
	formInfo: locales.ZodInfo | undefined,
	key: string,
	child: ZodPref,
	info?: locales.ZodInfo
): string | undefined {
	if (schema.type == 'record') return key;
	if (info?.key) return;
	if (info?.prefix && isSection(child)) return text(`${info.prefix}.$title`, { $default: key });
	return formInfo?.prefix ? text(`${formInfo.prefix}.${key}`, { $default: key }) : key;
}

export interface FieldChange {
	/** Where the value is in the form's value */
	path: string;
	/** The new value, or undefined when it was removed */
	value: unknown;
	/** Whether the field or a section it is in is marked as dangerous */
	danger: boolean;
}

/** The fields that differ between two values of a schema, where missing values are the same as the default */
export function changedFields(schema: FormSchema, before: any, after: any): FieldChange[] {
	return schemaFields(schema).flatMap(({ path, schema, danger }) => {
		const [previous, value] = [before, after].map(root => getByString(root, path) ?? schema.safeParse(undefined).data);
		return JSON.stringify(previous) === JSON.stringify(value) ? [] : [{ path, value, danger }];
	});
}

/** An incomplete value for a new array element to be edited from */
export function emptyElement(schema: ZodPref): unknown {
	const base = unwrap(schema);
	if (base.type == 'array') return Array.from({ length: minElements(base) }, () => emptyElement(base.element));
	if (base.type != 'object') return '';
	return Object.fromEntries(Object.entries<ZodPref>(base.shape).map(([key, child]) => [key, emptyElement(child)]));
}

/* Fields */

export interface Field {
	schema: ZodPref;
	/** Where the value is in the form's root value */
	path: string;
	optional?: boolean;
	/** What an emptied optional field is set to; `undefined` removes it */
	empty?: null;
	defaultValue?: unknown;
}

const withoutSpaces = (value: unknown) => String(value).replaceAll(' ', '');

/** Temporal values and byte sizes are compared as strings, since `==` throws or compares objects */
export function fieldValuesEqual(schema: ZodPref, a: unknown, b: unknown): boolean {
	if (!zIsTemporal(schema) && !isZodByteSize(schema)) return a == b;
	return a !== null && a !== undefined && b !== null && b !== undefined && withoutSpaces(a) == withoutSpaces(b);
}

export function removeField(root: any, path: string): void {
	const parts = path.split('.');
	const key = parts.pop()!;
	const parent = parts.length ? getByString<any, string>(root, parts.join('.')) : root;
	delete parent?.[key];
}

export interface FieldUpdate {
	/** Why the value is invalid */
	error: string | null;
	/** Whether the root value changed */
	changed: boolean;
}

/**
 * Validates a field's value and puts it in the root value, removing it when it is the default.
 * An emptied optional field is set to its empty value right away; other values are only validated unless `commit` is set.
 */
export function updateField(root: any, field: Field, value: unknown, commit: boolean = true): FieldUpdate {
	const { schema, path, optional, empty, defaultValue } = field;

	if (optional && (value === '' || value === null || value === undefined)) {
		if (getByString(root, path) === empty) return { error: null, changed: false };
		if (empty === null) setByString(root, path, null);
		else removeField(root, path);
		return { error: null, changed: true };
	}

	const result = schema.safeParse(value);
	if (!result.success) return { error: prettifyError(result.error), changed: false };
	if (!commit || fieldValuesEqual(schema, result.data, getByString(root, path))) return { error: null, changed: false };

	if (fieldValuesEqual(schema, defaultValue, result.data)) removeField(root, path);
	else setByString(root, path, result.data);

	return { error: null, changed: true };
}

/** The definitions of the checks that limit how many elements an array has */
function lengthChecks(schema: z.core.$ZodArray) {
	const checks = (schema._zod.def.checks ?? []) as z.core.$ZodChecks[];
	return checks.map(check => check._zod.def);
}

/** How many elements an array needs to have */
export function minElements(schema: z.core.$ZodArray): number {
	const limits = lengthChecks(schema).map(def =>
		def.check == 'min_length' ? def.minimum : def.check == 'length_equals' ? def.length : 0
	);
	return Math.max(0, ...limits);
}

/** How many elements an array can have */
export function maxElements(schema: z.core.$ZodArray): number {
	const limits = lengthChecks(schema).map(def =>
		def.check == 'max_length' ? def.maximum : def.check == 'length_equals' ? def.length : Infinity
	);
	return Math.min(Infinity, ...limits);
}

/** Sends a new secret, then drops it from the root value so later updates don't send it again. Manual forms keep it until they are saved. */
export async function saveSecret(form: FormContext, field: Field, secret: string): Promise<void> {
	const result = field.schema.safeParse(secret);
	if (!result.success) throw prettifyError(result.error);

	setByString(form.rootValue, field.path, result.data);
	if (form.manual) return void form.update();

	try {
		await form.update();
	} finally {
		removeField(form.rootValue, field.path);
	}
}

/** Localizes text for a field under its schema's prefix, falling back to `$default` or the name without one */
export function fieldText(
	info: locales.ZodInfo | undefined,
	name: string,
	replacements?: ReplacementOptions & Record<string, any>
): string {
	if (!info?.prefix) return replacements?.$default ?? name;
	return text(`${info.prefix}.${name}`, replacements);
}

export function fieldLabel(info: locales.ZodInfo | undefined, label: string | undefined, path: string): string {
	return info?.key ? text(info.key) : label || path;
}

export function fieldPlaceholder(info: locales.ZodInfo | undefined, label: string, noLabel?: boolean | 'placeholder'): string | undefined {
	if (noLabel == 'placeholder') return label;
	return info?.placeholder ? text(info.placeholder) : undefined;
}

/* Template literals */

export function isSchemaPart(part: unknown): part is z.core.$ZodType {
	return typeof part == 'object' && part !== null;
}

/** Splits a template literal into the values of its parts, using defaults when it does not match. */
export function splitTemplate(parts: readonly unknown[], template: unknown): string[] {
	const sources = parts.map((part, i) =>
		isSchemaPart(part)
			? `(?<part${i}>${part._zod.pattern?.source.replace(/^\^|\$$/g, '') ?? '.*'})`
			: String(part).replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
	);
	const groups = typeof template == 'string' ? new RegExp('^' + sources.join('') + '$').exec(template)?.groups : undefined;

	return parts.map((part, i) => {
		if (!isSchemaPart(part)) return String(part);
		return groups?.[`part${i}`] ?? (part._zod.def.type == 'literal' ? String([...(part._zod.values ?? [])][0]) : '');
	});
}

/** Replaces the value of one part of a template literal */
export function replaceTemplatePart(parts: readonly unknown[], template: unknown, index: number, part: string): string {
	const values = splitTemplate(parts, template);
	values[index] = part;
	return values.join('');
}

/** The text for a literal in a template literal part, localized when the part has a prefix */
export function partText(part: z.core.$ZodType, literal: string): string {
	const prefix = locales.zod.get(part)?.prefix;
	return prefix ? text(`${prefix}.${literal}`, { $default: literal }) : literal;
}

/* Byte sizes */

/** The amount and unit in the text of a byte size, where the amount is empty when there is no size */
export function splitByteSize(value: unknown): { amount: string; unit: ByteUnit } {
	// eslint-disable-next-line @typescript-eslint/no-base-to-string
	const [, amount, unit] = /^(.*?)\s*([a-z]*)$/i.exec(String(value ?? ''))!;
	return { amount, unit: unit && Number(amount) ? (unit as ByteUnit) : 'MiB' };
}

/** The units a byte size can be entered in, including the one it already uses */
export function byteUnits(current: ByteUnit): ByteUnit[] {
	const units: ByteUnit[] = ['B', 'KB', 'KiB', 'MB', 'MiB', 'GB', 'GiB', 'TB', 'TiB'];
	return units.includes(current) ? units : [...units, current];
}

/* Temporal */

export type TemporalKind = 'Duration' | 'Instant' | 'PlainDate' | 'PlainDateTime' | 'PlainTime' | 'PlainYearMonth' | 'ZonedDateTime';

export function temporalKind(schema: ZodTemporalSchema): TemporalKind {
	return schema._zod.def.class.name as TemporalKind;
}

/** Parses a value with a schema's Temporal class, or `null` when it is empty or invalid */
export function parseTemporal(schema: ZodTemporalSchema, input: unknown): any {
	if (input === null || input === undefined || input === '') return null;
	try {
		return schema._zod.def.class.from(input as any);
	} catch {
		return null;
	}
}

/** Text for a date and time or a time, including seconds only when there are any */
export function timeText(time: Temporal.PlainDateTime | Temporal.PlainTime): string {
	const smallestUnit = time.second || time.millisecond ? 'second' : 'minute';
	return time instanceof Temporal.PlainTime ? time.toString({ smallestUnit }) : time.toString({ smallestUnit, calendarName: 'never' });
}

/** The localized names of the months, starting with January */
export function monthNames(): string[] {
	return Array.from({ length: 12 }, (_, i) =>
		Temporal.PlainDate.from({ year: 2000, month: i + 1, day: 1 }).toLocaleString(undefined, { month: 'long' })
	);
}

export const exactUnits = ['seconds', 'minutes', 'hours', 'days'] as const;
export const calendarUnits = ['weeks', 'months', 'years'] as const;
export type DurationUnit = (typeof exactUnits)[number] | (typeof calendarUnits)[number];

/** The units a duration can be entered in, which only include calendar units when the schema can compare them */
export function durationUnits(schema: ZodTemporalSchema): DurationUnit[] {
	const allowsCalendarUnits = !!(schema._zod.def as { relativeTo?: unknown }).relativeTo || !schema._zod.def.checks?.length;
	return allowsCalendarUnits ? [...exactUnits, ...calendarUnits] : [...exactUnits];
}

/** A duration as a whole number of its largest exact unit, or as a single calendar field */
export function splitDuration(duration: Temporal.Duration): { amount: number; unit: DurationUnit } | null {
	const calendar = calendarUnits.filter(unit => duration[unit]);
	if (calendar.length) {
		if (calendar.length > 1 || exactUnits.some(unit => duration[unit]) || duration.milliseconds) return null;
		return { amount: duration[calendar[0]], unit: calendar[0] };
	}

	for (const unit of exactUnits.toReversed()) {
		const amount = duration.total(unit);
		if (Number.isInteger(amount)) return { amount, unit };
	}
	return null;
}

/** A duration's length in a unit, or `null` when it can't be converted, such as months without a reference date */
export function durationAmount(duration: Temporal.Duration | null, unit: DurationUnit): number | null {
	if (!duration) return null;
	const split = splitDuration(duration);
	if (split?.unit == unit) return split.amount;
	try {
		return duration.total({ unit });
	} catch {
		return null;
	}
}

/** A duration schema's limit in a unit, rounded inwards; durations are never negative */
export function durationBound(schema: ZodTemporalSchema, which: 'minimum' | 'maximum', unit: DurationUnit): number | undefined {
	const limit: Temporal.Duration | null = schema[which];
	if (!limit) return which == 'minimum' ? 0 : undefined;
	try {
		const total = limit.total({ unit });
		return which == 'minimum' ? Math.ceil(total) : Math.floor(total);
	} catch {
		return undefined;
	}
}

export interface TimeZoneGroup {
	/** Empty for zones outside a region, such as `UTC` */
	region: string;
	zones: { id: string; label: string }[];
}

let timeZoneGroups: TimeZoneGroup[] | undefined;

/** Time zones grouped by region and labeled with their current UTC offset */
export function groupedTimeZones(): TimeZoneGroup[] {
	if (timeZoneGroups) return timeZoneGroups;

	const groups = new Map<string, TimeZoneGroup['zones']>();
	for (const id of timeZones) {
		const [region, ...rest] = id.split('/');
		const place = (rest.length ? rest.join(' / ') : region).replaceAll('_', ' ');
		const offset = Temporal.Now.zonedDateTimeISO(id).offset;
		const key = rest.length ? region : '';
		const zones = groups.get(key) ?? [];
		zones.push({ id, label: `${place} (UTC${offset})` });
		groups.set(key, zones);
	}

	timeZoneGroups = Array.from(groups, ([region, zones]) => ({ region, zones }));
	return timeZoneGroups;
}
