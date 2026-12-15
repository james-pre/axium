import { timeZones, type SecretInfo, type ZodPref, type ZodTemporalSchema } from '@axium/core';
import feature from '@axium/core/features';
import * as locales from '@james-pre/locales';
import { showModal } from '@nativescript-community/svelte-native';
import type { z } from 'zod';
import FormDialog from '../lib/FormDialog.svelte';

/** The schema a modifier or composite is rendered as */
function inner(schema: ZodPref): ZodPref | undefined {
	switch (schema.type) {
		case 'readonly':
		case 'default':
		case 'nullable':
		case 'optional':
		case 'nonoptional':
		case 'success':
			return schema.def.innerType;
		case 'pipe':
			return schema.def.in;
		case 'union':
			return schema.def.options[0];
		case 'intersection':
			return schema.def.left;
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

export function isOptional(schema: ZodPref): boolean {
	return schema.safeParse(undefined).success && schema.safeParse(undefined).data === undefined;
}

/** Context holding a getter for information about secret fields, keyed by path */
export const secretsContext = Symbol('ZodForm:secrets');
export type SecretsGetter = () => Record<string, SecretInfo> | undefined;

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

export type TemporalKind = 'Duration' | 'Instant' | 'PlainDate' | 'PlainDateTime' | 'PlainTime' | 'PlainYearMonth' | 'ZonedDateTime';

export function temporalKind(schema: ZodTemporalSchema): TemporalKind {
	return schema._zod.def.class.name as TemporalKind;
}

export const exactUnits = ['seconds', 'minutes', 'hours', 'days'] as const;
export const calendarUnits = ['weeks', 'months', 'years'] as const;
export type DurationUnit = (typeof exactUnits)[number] | (typeof calendarUnits)[number];

const measureUnits: Record<DurationUnit, string> = {
	seconds: 'SECOND',
	minutes: 'MINUTE',
	hours: 'HOUR',
	days: 'DAY',
	weeks: 'WEEK',
	months: 'MONTH',
	years: 'YEAR',
};

/** The localized name of a duration unit, pluralized for `amount` */
export function unitName(unit: DurationUnit, amount: number): string {
	const locale = android.icu.util.ULocale.forLocale(java.util.Locale.getDefault());
	const measure = new android.icu.util.Measure(
		java.lang.Double.valueOf(amount),
		(android.icu.util.MeasureUnit as any)[measureUnits[unit]] as android.icu.util.MeasureUnit
	);
	const formatted = android.icu.text.MeasureFormat.getInstance(locale, android.icu.text.MeasureFormat.FormatWidth.WIDE).format(measure);
	const number = android.icu.text.NumberFormat.getInstance(locale).format(amount);
	return formatted.replace(number, '').trim() || unit;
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

let zoneOptions: { value: string; label: string; group?: string }[] | undefined;

/** Time zones grouped by region and labeled with their current UTC offset */
export function timeZoneOptions(): { value: string; label: string; group?: string }[] {
	if (zoneOptions) return zoneOptions;
	zoneOptions = timeZones
		.map(id => {
			const [region, ...rest] = id.split('/');
			const place = (rest.length ? rest.join(' / ') : region).replaceAll('_', ' ');
			const offset = Temporal.Now.zonedDateTimeISO(id).offset;
			return { value: id, label: `${place} (UTC${offset})`, group: rest.length ? region.replaceAll('_', ' ') : undefined };
		})
		.sort((a, b) => (a.group ?? '').localeCompare(b.group ?? ''));
	return zoneOptions;
}

export interface FormOptions<S extends z.ZodObject> {
	title: string;
	schema: S;
	initial?: Partial<z.input<S>>;
	submitText: string;
	localeInfo?: locales.ZodInfo;
}

/** Asks the user to fill in a form for `schema`, resolving with the parsed value, or `undefined` if they cancel. */
export async function showForm<S extends z.ZodObject>(options: FormOptions<S>): Promise<z.infer<S> | undefined> {
	const result = await showModal<{ value: z.infer<S> } | undefined, FormOptions<S>>({
		page: FormDialog,
		props: options,
		fullscreen: false,
	});
	return result?.value;
}
