/**
 * Provides the parts of `Intl` that Axium uses, backed by Android's ICU4J, on runtimes built without `Intl`.
 * Import this module before anything else so modules that use `Intl` when they load find it.
 */

const { ULocale } = android.icu.util;

type ULocale = android.icu.util.ULocale;

/** Thrown for `Intl` features this shim does not implement. */
export class UnsupportedIntlError extends Error {
	constructor(feature: string) {
		super(`${feature} is not supported by the Axium Intl shim`);
		this.name = 'UnsupportedIntlError';
	}
}

function* javaItems<T>(array: androidNative.Array<T>): Generator<T> {
	for (let i = 0; i < array.length; i++) yield array[i];
}

function sdkAtLeast(level: number): boolean {
	return android.os.Build.VERSION.SDK_INT >= level;
}

let availableLanguages: Set<string> | null = null;

/** Picks the first requested locale ICU has data for, falling back to the system locale. */
function resolveLocale(locales?: string | readonly string[]): ULocale {
	availableLanguages ??= new Set(Array.from(javaItems(ULocale.getAvailableLocales()), locale => locale.getLanguage()));

	const requested = locales === undefined ? [] : typeof locales == 'string' ? [locales] : locales;
	for (const tag of requested) {
		const locale = ULocale.forLanguageTag(tag);
		if (availableLanguages.has(locale.getLanguage())) return locale;
	}

	return ULocale.getDefault();
}

let timeZoneIds: Map<string, string> | null = null;

const utcAliases = new Set(['Etc/UTC', 'Etc/GMT', 'GMT']);

/** Resolves a time zone name case-insensitively, throwing a `RangeError` for unknown names like `Intl` does. */
function resolveTimeZone(value?: string): string {
	if (value === undefined) {
		const id = android.icu.util.TimeZone.getDefault().getID();
		return utcAliases.has(id) ? 'UTC' : id;
	}

	if (!timeZoneIds) {
		timeZoneIds = new Map();
		for (const id of javaItems(android.icu.util.TimeZone.getAvailableIDs())) timeZoneIds.set(id.toLowerCase(), id);
	}

	const id = timeZoneIds.get(String(value).toLowerCase());
	if (!id) throw new RangeError(`Invalid time zone specified: ${value}`);
	return utcAliases.has(id) ? 'UTC' : id;
}

function supportedValuesOf(key: string): string[] {
	if (key != 'timeZone') throw new UnsupportedIntlError(`Intl.supportedValuesOf('${key}')`);

	const ids = android.icu.util.TimeZone.getAvailableIDs(android.icu.util.TimeZone.SystemTimeZoneType.CANONICAL_LOCATION, null!, null!);
	return Array.from(javaItems(ids.toArray()), String).sort();
}

const componentSymbols = {
	weekday: { narrow: 'EEEEE', short: 'EEE', long: 'EEEE' },
	era: { narrow: 'GGGGG', short: 'G', long: 'GGGG' },
	year: { numeric: 'y', '2-digit': 'yy' },
	month: { numeric: 'M', '2-digit': 'MM', narrow: 'MMMMM', short: 'MMM', long: 'MMMM' },
	day: { numeric: 'd', '2-digit': 'dd' },
	minute: { numeric: 'm', '2-digit': 'mm' },
	second: { numeric: 's', '2-digit': 'ss' },
	timeZoneName: { short: 'z', long: 'zzzz', shortOffset: 'O', longOffset: 'OOOO', shortGeneric: 'v', longGeneric: 'vvvv' },
} as const satisfies Record<string, Record<string, string>>;

type Component = keyof typeof componentSymbols | 'hour';

const dateComponents = ['weekday', 'year', 'month', 'day'] as const;

const timeComponents = ['hour', 'minute', 'second'] as const;

const hourCycleSymbols = { h11: 'K', h12: 'h', h23: 'H', h24: 'k' } as const;

const unsupportedOptions = ['numberingSystem', 'dayPeriod', 'fractionalSecondDigits', 'formatMatcher'] as const;

/** Calendars this shim formats with, both as the proleptic Gregorian calendar */
const calendars = ['gregory', 'iso8601'] as const;

/** Every option `Intl.DateTimeFormat` reads, in the order ECMA-402 reads them */
const optionNames = [
	'localeMatcher',
	'calendar',
	'numberingSystem',
	'hour12',
	'hourCycle',
	'timeZone',
	'weekday',
	'era',
	'year',
	'month',
	'day',
	'dayPeriod',
	'hour',
	'minute',
	'second',
	'fractionalSecondDigits',
	'timeZoneName',
	'formatMatcher',
	'dateStyle',
	'timeStyle',
] as const;

/** Reads each option by name like ECMA-402's GetOption, so options objects that only answer reads, such as proxies, work. */
function readOptions(options: object | undefined): DateTimeFormatOptions {
	const result: Record<string, unknown> = {};
	if (options === undefined) return result;
	for (const name of optionNames) {
		const value = (options as Record<string, unknown>)[name];
		if (value !== undefined) result[name] = value;
	}
	return result;
}

/** The earliest time `Date` can represent, used to make ICU's Gregorian calendar proleptic like `Intl`'s */
const earliestTime = -8.64e15;

const styles = {
	full: android.icu.text.DateFormat.FULL,
	long: android.icu.text.DateFormat.LONG,
	medium: android.icu.text.DateFormat.MEDIUM,
	short: android.icu.text.DateFormat.SHORT,
} as const;

type Style = keyof typeof styles;

interface DateTimeFormatOptions {
	timeZone?: string;
	dateStyle?: Style;
	timeStyle?: Style;
	hour?: 'numeric' | '2-digit';
	hour12?: boolean;
	hourCycle?: keyof typeof hourCycleSymbols;
	[option: string]: unknown;
}

function option<T extends string>(options: DateTimeFormatOptions, name: string, allowed: readonly T[]): T | undefined {
	const value = options[name];
	if (value === undefined) return undefined;
	if (!allowed.includes(value as T))
		throw new RangeError(`Value ${JSON.stringify(value)} out of range for Intl.DateTimeFormat options property ${name}`);
	return value as T;
}

/** Which components to add when none are given, following ECMA-402's ToDateTimeOptions */
type Defaults = 'date' | 'time' | 'all';

function withDefaults(options: DateTimeFormatOptions, required: 'any' | 'date' | 'time', defaults: Defaults): DateTimeFormatOptions {
	const result = { ...options };
	let needDefaults = result.dateStyle === undefined && result.timeStyle === undefined;

	if (required != 'time' && dateComponents.some(name => result[name] !== undefined)) needDefaults = false;
	if (required != 'date' && timeComponents.some(name => result[name] !== undefined)) needDefaults = false;

	if (!needDefaults) return result;

	if (defaults != 'time') for (const name of ['year', 'month', 'day'] as const) result[name] = 'numeric';
	if (defaults != 'date') for (const name of timeComponents) result[name] = 'numeric';
	return result;
}

/** The locale's `hc` extension, or else the 12 or 24-hour time the user chose in Android's settings */
function defaultHourCycle(locale: ULocale): keyof typeof hourCycleSymbols {
	const localeHourCycle = locale.getUnicodeLocaleType('hc');
	if (localeHourCycle && localeHourCycle in hourCycleSymbols) return localeHourCycle as keyof typeof hourCycleSymbols;
	return android.text.format.DateFormat.is24HourFormat(com.tns.NativeScriptApplication.getInstance()) ? 'h23' : 'h12';
}

function hourSymbol(options: DateTimeFormatOptions): string {
	if (options.hourCycle)
		return hourCycleSymbols[option(options, 'hourCycle', Object.keys(hourCycleSymbols) as (keyof typeof hourCycleSymbols)[])!];
	if (options.hour12 !== undefined) return options.hour12 ? 'h' : 'H';
	return 'j';
}

/** Builds an ICU skeleton such as `yMMMdjm` from component options. */
function skeleton(options: DateTimeFormatOptions): string {
	let result = '';

	for (const [name, symbols] of Object.entries(componentSymbols) as [Component, Record<string, string>][]) {
		const value = option(options, name, Object.keys(symbols));
		if (value) result += symbols[value];

		if (name != 'day') continue;

		const hour = option(options, 'hour', ['numeric', '2-digit']);
		if (hour) result += hourSymbol(options).repeat(hour == '2-digit' ? 2 : 1);
	}

	return result;
}

function createIcuFormat(locale: ULocale, options: DateTimeFormatOptions): android.icu.text.DateFormat {
	const dateStyle = option(options, 'dateStyle', Object.keys(styles) as Style[]);
	const timeStyle = option(options, 'timeStyle', Object.keys(styles) as Style[]);

	if (!dateStyle && !timeStyle) {
		const generator = android.icu.text.DateTimePatternGenerator.getInstance(locale);
		const pattern = generator.getBestPattern(skeleton(options), android.icu.text.DateTimePatternGenerator.MATCH_HOUR_FIELD_LENGTH);
		return prolepticGregorian(new android.icu.text.SimpleDateFormat(pattern, locale));
	}

	if (skeleton(options)) throw new TypeError('dateStyle and timeStyle can not be combined with other date and time options');

	if (dateStyle && timeStyle)
		return prolepticGregorian(android.icu.text.DateFormat.getDateTimeInstance(styles[dateStyle], styles[timeStyle], locale));
	if (dateStyle) return prolepticGregorian(android.icu.text.DateFormat.getDateInstance(styles[dateStyle], locale));
	return prolepticGregorian(android.icu.text.DateFormat.getTimeInstance(styles[timeStyle!], locale));
}

/** Stops ICU from switching to the Julian calendar before 1582, which `Intl` never does. */
function prolepticGregorian(format: android.icu.text.DateFormat): android.icu.text.DateFormat {
	const calendar = format.getCalendar();
	if (calendar instanceof android.icu.util.GregorianCalendar) calendar.setGregorianChange(new java.util.Date(earliestTime));
	return format;
}

const partTypes = [
	[android.icu.text.DateFormat.Field.ERA, 'era'],
	[android.icu.text.DateFormat.Field.YEAR, 'year'],
	[android.icu.text.DateFormat.Field.EXTENDED_YEAR, 'year'],
	[android.icu.text.DateFormat.Field.YEAR_WOY, 'year'],
	[android.icu.text.DateFormat.Field.MONTH, 'month'],
	[android.icu.text.DateFormat.Field.DAY_OF_MONTH, 'day'],
	[android.icu.text.DateFormat.Field.DAY_OF_WEEK, 'weekday'],
	[android.icu.text.DateFormat.Field.DOW_LOCAL, 'weekday'],
	[android.icu.text.DateFormat.Field.HOUR_OF_DAY0, 'hour'],
	[android.icu.text.DateFormat.Field.HOUR_OF_DAY1, 'hour'],
	[android.icu.text.DateFormat.Field.HOUR0, 'hour'],
	[android.icu.text.DateFormat.Field.HOUR1, 'hour'],
	[android.icu.text.DateFormat.Field.MINUTE, 'minute'],
	[android.icu.text.DateFormat.Field.SECOND, 'second'],
	[android.icu.text.DateFormat.Field.MILLISECOND, 'fractionalSecond'],
	[android.icu.text.DateFormat.Field.AM_PM, 'dayPeriod'],
	[android.icu.text.DateFormat.Field.TIME_ZONE, 'timeZoneName'],
] as const;

/** The `Intl` part type of a run of ICU's formatted output, from its field attributes */
function partType(attributes: java.util.Set<any>): string {
	for (const [field, type] of partTypes) {
		if (attributes.contains(field)) return type;
	}
	return 'literal';
}

/** Converts a time to a `java.util.Date`, throwing a `RangeError` for invalid times like `Intl` does. */
function toJavaDate(date: Date | number): java.util.Date {
	const time = Number(date);
	if (!Number.isFinite(time)) throw new RangeError('Invalid time value');
	return new java.util.Date(time);
}

interface DateTimeFormatPart {
	type: string;
	value: string;
}

class DateTimeFormat {
	readonly #locale: ULocale;
	readonly #options: DateTimeFormatOptions;
	/** Whether the device's time zone is used, which can change at any time */
	readonly #isLocal: boolean;
	#timeZone: string;
	readonly #format: android.icu.text.DateFormat;

	#rangeFormat: android.icu.text.DateIntervalFormat | null = null;

	readonly #calendar: (typeof calendars)[number];

	constructor(
		locales?: string | readonly string[],
		requested?: object,
		required: 'any' | 'date' | 'time' = 'any',
		defaults: Defaults = 'date'
	) {
		const options = readOptions(requested);
		for (const name of unsupportedOptions) {
			if (options[name] !== undefined) throw new UnsupportedIntlError(`The Intl.DateTimeFormat option ${name}`);
		}

		this.#locale = resolveLocale(locales);
		this.#calendar = option(options, 'calendar', calendars) ?? 'gregory';
		this.#isLocal = options.timeZone === undefined;
		this.#timeZone = resolveTimeZone(options.timeZone);

		if (options.hourCycle === undefined && options.hour12 === undefined) options.hourCycle = defaultHourCycle(this.#locale);

		this.#options = withDefaults(options, required, defaults);
		this.#format = createIcuFormat(
			this.#calendar == 'iso8601' ? this.#locale.setKeywordValue('calendar', 'iso8601') : this.#locale,
			this.#options
		);
		this.#format.setTimeZone(android.icu.util.TimeZone.getTimeZone(this.#timeZone));
	}

	#followDevice(): void {
		if (!this.#isLocal) return;
		const timeZone = resolveTimeZone();
		if (timeZone == this.#timeZone) return;
		this.#timeZone = timeZone;
		this.#format.setTimeZone(android.icu.util.TimeZone.getTimeZone(timeZone));
		this.#rangeFormat = null;
	}

	format = (date: Date | number = Date.now()): string => {
		this.#followDevice();
		return this.#format.format(toJavaDate(date));
	};

	formatToParts(date: Date | number = Date.now()): DateTimeFormatPart[] {
		this.#followDevice();
		const javaDate = toJavaDate(date);
		const text = this.#format.format(javaDate);
		const iterator = this.#format.formatToCharacterIterator(javaDate);
		const parts: DateTimeFormatPart[] = [];

		for (let start = iterator.getBeginIndex(); start < iterator.getEndIndex();) {
			iterator.setIndex(start);
			const end = iterator.getRunLimit();
			const type = partType(iterator.getAttributes().keySet());
			const value = text.slice(start, end);
			const previous = parts.at(-1);

			if (type == 'literal' && previous?.type == 'literal') previous.value += value;
			else parts.push({ type, value });

			start = end;
		}

		return parts;
	}

	formatRange(start: Date | number, end: Date | number): string {
		this.#followDevice();
		const [first, last] = [toJavaDate(start), toJavaDate(end)];

		if (!this.#rangeFormat) {
			const pattern = (this.#format as android.icu.text.SimpleDateFormat).toPattern();
			const { DateIntervalFormat, DateTimePatternGenerator } = android.icu.text;
			const skeleton = DateTimePatternGenerator.getInstance(this.#locale).getSkeleton(pattern);
			this.#rangeFormat = DateIntervalFormat.getInstance(skeleton, this.#locale);
			this.#rangeFormat.setTimeZone(android.icu.util.TimeZone.getTimeZone(this.#timeZone));
		}

		return this.#rangeFormat.format(new android.icu.util.DateInterval(first.getTime(), last.getTime()));
	}

	resolvedOptions() {
		this.#followDevice();
		return {
			...this.#options,
			locale: this.#locale.toLanguageTag(),
			calendar: this.#calendar,
			numberingSystem: 'latn',
			timeZone: this.#timeZone,
		};
	}

	static supportedLocalesOf(): never {
		throw new UnsupportedIntlError('Intl.DateTimeFormat.supportedLocalesOf');
	}
}

/** Lets a class be called without `new`, as `Intl` constructors can. */
function callable<T extends abstract new (...args: any[]) => any>(type: T): T {
	return new Proxy(type, {
		apply: (target, _, args) => Reflect.construct(target, args),
	});
}

const dateTimeFields: Record<string, number> = {
	era: android.icu.text.DateTimePatternGenerator.ERA,
	year: android.icu.text.DateTimePatternGenerator.YEAR,
	quarter: android.icu.text.DateTimePatternGenerator.QUARTER,
	month: android.icu.text.DateTimePatternGenerator.MONTH,
	weekOfYear: android.icu.text.DateTimePatternGenerator.WEEK_OF_YEAR,
	weekday: android.icu.text.DateTimePatternGenerator.WEEKDAY,
	day: android.icu.text.DateTimePatternGenerator.DAY,
	dayPeriod: android.icu.text.DateTimePatternGenerator.DAYPERIOD,
	hour: android.icu.text.DateTimePatternGenerator.HOUR,
	minute: android.icu.text.DateTimePatternGenerator.MINUTE,
	second: android.icu.text.DateTimePatternGenerator.SECOND,
	timeZoneName: android.icu.text.DateTimePatternGenerator.ZONE,
};

class DisplayNames {
	readonly #locale: ULocale;
	readonly #type: 'region' | 'language' | 'dateTimeField';

	constructor(locales: string | readonly string[] | undefined, options: { type: string; style?: string; fallback?: string }) {
		if (options.type != 'region' && options.type != 'language' && options.type != 'dateTimeField')
			throw new UnsupportedIntlError(`Intl.DisplayNames of type ${options.type}`);
		if (options.style !== undefined && options.style != 'long')
			throw new UnsupportedIntlError(`Intl.DisplayNames with style ${options.style}`);
		if (options.fallback !== undefined && options.fallback != 'code')
			throw new UnsupportedIntlError(`Intl.DisplayNames with fallback ${options.fallback}`);
		this.#locale = resolveLocale(locales);
		this.#type = options.type;
	}

	of(code: string): string {
		if (this.#type == 'language') {
			const { DIALECT_NAMES } = android.icu.text.LocaleDisplayNames.DialectHandling;
			return android.icu.text.LocaleDisplayNames.getInstance(this.#locale, DIALECT_NAMES).localeDisplayName(code);
		}
		if (this.#type == 'region') return android.icu.text.LocaleDisplayNames.getInstance(this.#locale).regionDisplayName(code);

		const field = dateTimeFields[code];
		if (field === undefined) throw new RangeError(`Invalid date time field: ${code}`);
		if (!sdkAtLeast(28)) throw new UnsupportedIntlError('Intl.DisplayNames of type dateTimeField before Android 9');

		const { DisplayWidth } = android.icu.text.DateTimePatternGenerator;
		return android.icu.text.DateTimePatternGenerator.getInstance(this.#locale).getFieldDisplayName(field, DisplayWidth.WIDE);
	}
}

const listTypes = { conjunction: 'AND', disjunction: 'OR', unit: 'UNITS' } as const;

const listWidths = { long: 'WIDE', short: 'SHORT', narrow: 'NARROW' } as const;

class ListFormat {
	readonly #locale: ULocale;
	readonly #type: keyof typeof listTypes;
	readonly #style: keyof typeof listWidths;

	constructor(locales?: string | readonly string[], options: { type?: keyof typeof listTypes; style?: keyof typeof listWidths } = {}) {
		this.#locale = resolveLocale(locales);
		this.#type = options.type ?? 'conjunction';
		this.#style = options.style ?? 'long';
		if (!(this.#type in listTypes)) throw new RangeError(`Invalid list type: ${this.#type}`);
		if (!(this.#style in listWidths)) throw new RangeError(`Invalid list style: ${this.#style}`);
	}

	format(items: Iterable<string>): string {
		const list = new java.util.ArrayList<string>();
		for (const item of items) list.add(String(item));

		if (this.#type == 'conjunction' && this.#style == 'long' && !sdkAtLeast(33))
			return android.icu.text.ListFormatter.getInstance(this.#locale).format(list);

		if (!sdkAtLeast(33))
			throw new UnsupportedIntlError(`Intl.ListFormat of type ${this.#type} with style ${this.#style} before Android 13`);

		const { Type, Width } = android.icu.text.ListFormatter;
		return android.icu.text.ListFormatter.getInstance(this.#locale, Type[listTypes[this.#type]], Width[listWidths[this.#style]]).format(
			list
		);
	}
}

class PluralRules {
	readonly #rules: android.icu.text.PluralRules;

	constructor(locales?: string | readonly string[], options: { type?: string } = {}) {
		if (options.type !== undefined && options.type != 'cardinal')
			throw new UnsupportedIntlError(`Intl.PluralRules of type ${options.type}`);
		this.#rules = android.icu.text.PluralRules.forLocale(resolveLocale(locales));
	}

	select(count: number): string {
		return this.#rules.select(Number(count));
	}
}

interface NumberFormatOptions {
	style?: 'decimal' | 'percent';
	notation?: 'standard' | 'compact';
	minimumFractionDigits?: number;
	maximumFractionDigits?: number;
	/** Other values are converted to a boolean */
	useGrouping?: boolean | number;
}

const numberFormatOptions = new Set(['style', 'notation', 'minimumFractionDigits', 'maximumFractionDigits', 'useGrouping']);

class NumberFormat {
	readonly #format: android.icu.text.NumberFormat;

	constructor(locales?: string | readonly string[], options: NumberFormatOptions = {}) {
		for (const [name, value] of Object.entries(options)) {
			if (value !== undefined && !numberFormatOptions.has(name)) throw new UnsupportedIntlError(`Intl.NumberFormat with ${name}`);
		}
		const { style = 'decimal', notation = 'standard' } = options;
		if (style != 'decimal' && style != 'percent') throw new UnsupportedIntlError(`Intl.NumberFormat of style ${String(style)}`);
		if (notation != 'standard' && notation != 'compact')
			throw new UnsupportedIntlError(`Intl.NumberFormat with ${String(notation)} notation`);
		if (style == 'percent' && notation == 'compact') throw new UnsupportedIntlError('Intl.NumberFormat of compact percentages');

		const locale = resolveLocale(locales);
		const { CompactDecimalFormat, NumberFormat } = android.icu.text;
		if (notation == 'compact') this.#format = CompactDecimalFormat.getInstance(locale, CompactDecimalFormat.CompactStyle.SHORT);
		else this.#format = style == 'percent' ? NumberFormat.getPercentInstance(locale) : NumberFormat.getInstance(locale);

		const { minimumFractionDigits: minimum, maximumFractionDigits: maximum, useGrouping } = options;
		if (maximum !== undefined) this.#format.setMaximumFractionDigits(maximum);
		if (minimum !== undefined) this.#format.setMinimumFractionDigits(minimum);
		if (useGrouping !== undefined) this.#format.setGroupingUsed(!!useGrouping);
		this.#format.setRoundingMode(android.icu.math.BigDecimal.ROUND_HALF_UP);
	}

	format(value: number | bigint): string {
		return typeof value == 'bigint' ? this.#format.format(new java.math.BigInteger(String(value))) : this.#format.format(Number(value));
	}
}

interface Segment {
	segment: string;
	index: number;
	input: string;
	/** Whether the segment has letters or numbers, only for words */
	isWordLike?: boolean;
}

class Segmenter {
	readonly #locale: ULocale;
	readonly #granularity: 'grapheme' | 'word' | 'sentence';

	constructor(locales?: string | readonly string[], options: { granularity?: 'grapheme' | 'word' | 'sentence' } = {}) {
		this.#locale = resolveLocale(locales);
		this.#granularity = options.granularity ?? 'grapheme';
	}

	*segment(input: string): Generator<Segment> {
		const { BreakIterator } = android.icu.text;
		const isWord = this.#granularity == 'word';
		const breaks = isWord
			? BreakIterator.getWordInstance(this.#locale)
			: this.#granularity == 'sentence'
				? BreakIterator.getSentenceInstance(this.#locale)
				: BreakIterator.getCharacterInstance(this.#locale);
		breaks.setText(input);

		for (let start = breaks.first(), end = breaks.next(); end != BreakIterator.DONE; start = end, end = breaks.next()) {
			const segment: Segment = { segment: input.slice(start, end), index: start, input };
			if (isWord) segment.isWordLike = breaks.getRuleStatus() >= BreakIterator.WORD_NONE_LIMIT;
			yield segment;
		}
	}
}

class Locale {
	readonly #locale: ULocale;

	constructor(tag: string) {
		this.#locale = ULocale.forLanguageTag(tag);
	}

	getWeekInfo(): { firstDay: number } {
		const sundayFirst = android.icu.util.Calendar.getInstance(this.#locale).getFirstDayOfWeek();
		return { firstDay: ((sundayFirst + 5) % 7) + 1 };
	}

	toString(): string {
		return this.#locale.toLanguageTag();
	}
}

function getCanonicalLocales(locales?: string | readonly string[]): string[] {
	const tags = locales === undefined ? [] : typeof locales == 'string' ? [locales] : locales;
	const canonical = tags.map(tag => {
		try {
			return new ULocale.Builder().setLanguageTag(tag).build().toLanguageTag();
		} catch {
			throw new RangeError(`Incorrect locale information provided: ${tag}`);
		}
	});
	return [...new Set(canonical)];
}

function unsupportedConstructor(name: string) {
	return class {
		constructor() {
			throw new UnsupportedIntlError(`Intl.${name}`);
		}
	};
}

function installIntl(): void {
	const shim = {
		DateTimeFormat: callable(DateTimeFormat),
		DisplayNames,
		ListFormat,
		PluralRules,
		NumberFormat: callable(NumberFormat),
		Collator: unsupportedConstructor('Collator'),
		RelativeTimeFormat: unsupportedConstructor('RelativeTimeFormat'),
		Segmenter,
		Locale,
		supportedValuesOf,
		getCanonicalLocales,
	};

	Object.defineProperty(globalThis, 'Intl', { value: shim, writable: true, configurable: true, enumerable: false });

	function localeMethod(required: 'any' | 'date' | 'time', defaults: Defaults) {
		return function (this: Date, locales?: string | readonly string[], options?: DateTimeFormatOptions): string {
			if (!Number.isFinite(this.getTime())) return 'Invalid Date';
			return new DateTimeFormat(locales, options, required, defaults).format(this);
		};
	}

	const numberMethod = {
		value: function (this: number | bigint, locales?: string | readonly string[], options?: NumberFormatOptions): string {
			// `fullwide` isn't a language, and is only given to write numbers with the digits 0 to 9
			return new NumberFormat(locales == 'fullwide' ? 'en' : locales, options).format(this);
		},
		writable: true,
		configurable: true,
	};
	Object.defineProperty(Number.prototype, 'toLocaleString', numberMethod);
	Object.defineProperty(BigInt.prototype, 'toLocaleString', numberMethod);

	Object.defineProperties(Date.prototype, {
		toLocaleString: { value: localeMethod('any', 'all'), writable: true, configurable: true },
		toLocaleDateString: { value: localeMethod('date', 'date'), writable: true, configurable: true },
		toLocaleTimeString: { value: localeMethod('time', 'time'), writable: true, configurable: true },
	});
}

if (typeof Intl == 'undefined') installIntl();
