import { groupedTimeZones, type DurationUnit } from '@axium/client/forms';
import type * as locales from '@james-pre/locales';
import { showModal } from '@nativescript-community/svelte-native';
import type { z } from 'zod';
import FormDialog from '../lib/FormDialog.svelte';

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

let zoneOptions: { value: string; label: string; group?: string }[] | undefined;

/** Time zones labeled with their current UTC offset, as options for a select grouped by region */
export function timeZoneOptions(): { value: string; label: string; group?: string }[] {
	zoneOptions ??= groupedTimeZones().flatMap(({ region, zones }) =>
		zones.map(({ id, label }) => ({ value: id, label, group: region ? region.replaceAll('_', ' ') : undefined }))
	);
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
