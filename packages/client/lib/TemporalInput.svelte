<script lang="ts" module>
	import { timeZones, type ZodTemporalSchema } from '@axium/core';

	export type TemporalKind = 'Duration' | 'Instant' | 'PlainDate' | 'PlainDateTime' | 'PlainTime' | 'PlainYearMonth' | 'ZonedDateTime';

	const exactUnits = ['seconds', 'minutes', 'hours', 'days'] as const;
	const calendarUnits = ['weeks', 'months', 'years'] as const;
	type DurationUnit = (typeof exactUnits)[number] | (typeof calendarUnits)[number];

	/** The localized name of a duration unit, pluralized for `amount` */
	function unitName(unit: DurationUnit, amount: number): string {
		const format = new Intl.NumberFormat(undefined, { style: 'unit', unit: unit.slice(0, -1), unitDisplay: 'long' });
		return format.formatToParts(amount).find(part => part.type == 'unit')?.value ?? unit;
	}

	/** A duration as a whole number of its largest exact unit, or as a single calendar field */
	function splitDuration(duration: Temporal.Duration): { amount: number; unit: DurationUnit } | null {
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

	interface TimeZoneGroup {
		region: string;
		zones: { id: string; label: string }[];
	}

	let timeZoneGroups: TimeZoneGroup[] | undefined;

	/** Time zones grouped by region and labeled with their current UTC offset */
	function groupedTimeZones(): TimeZoneGroup[] {
		if (timeZoneGroups) return timeZoneGroups;

		const groups = new Map<string, TimeZoneGroup['zones']>();
		for (const id of timeZones) {
			const [region, ...rest] = id.split('/');
			const place = (rest.length ? rest.join(' / ') : region).replaceAll('_', ' ');
			const offset = Temporal.Now.zonedDateTimeISO(id).offset;
			const zones = groups.get(rest.length ? region : '') ?? [];
			zones.push({ id, label: `${place} (UTC${offset})` });
			groups.set(rest.length ? region : '', zones);
		}

		timeZoneGroups = Array.from(groups, ([region, zones]) => ({ region, zones }));
		return timeZoneGroups;
	}

	/** Text for a date and time or time input, including seconds only when there are any */
	function inputText(time: Temporal.PlainDateTime | Temporal.PlainTime): string {
		const smallestUnit = time.second || time.millisecond ? 'second' : 'minute';
		return time instanceof Temporal.PlainTime
			? time.toString({ smallestUnit })
			: time.toString({ smallestUnit, calendarName: 'never' });
	}

	function shortZoneName(timeZone: string): string {
		const format = new Intl.DateTimeFormat(undefined, { timeZone, timeZoneName: 'short' });
		return format.formatToParts().find(part => part.type == 'timeZoneName')?.value ?? timeZone;
	}
</script>

<script lang="ts">
	interface Props {
		id?: string;
		schema: ZodTemporalSchema;
		value: unknown;
		required?: boolean;
		readonly?: boolean;
		invalid?: boolean;
		/** Called with the new value as an RFC 9557 or ISO 8601 string, or `null` once it is emptied */
		onchange(value: string | null, event: Event): void;
	}

	let { id, schema, value, required, readonly, invalid, onchange }: Props = $props();

	const kind = $derived(schema._zod.def.class.name as TemporalKind);

	function from(input: unknown): any {
		if (input === null || input === undefined || input === '') return null;
		try {
			return schema._zod.def.class.from(input as any);
		} catch {
			return null;
		}
	}

	const parsed = $derived(from(value));
	const deviceZone = Temporal.Now.timeZoneId();

	function bound(which: 'minimum' | 'maximum', toText: (value: any) => string): string | undefined {
		const limit = schema[which];
		return limit ? toText(limit) : undefined;
	}

	function emit(event: Event, next: () => string | null) {
		try {
			onchange(next(), event);
		} catch {
			onchange((event.currentTarget as HTMLInputElement).value || null, event);
		}
	}

	function inputValue(event: Event): string {
		return (event.currentTarget as HTMLInputElement | HTMLSelectElement).value;
	}

	/* Zoned date and time */

	let chosenZone = $state<string>();
	const zone = $derived(chosenZone ?? (parsed as Temporal.ZonedDateTime | null)?.timeZoneId ?? deviceZone);

	function zonedText(zoned: Temporal.ZonedDateTime | null, timeZone: string): string {
		return zoned ? inputText(zoned.withTimeZone(timeZone).toPlainDateTime()) : '';
	}

	function emitZoned(event: Event, local: string, timeZone: string) {
		emit(event, () => (local ? Temporal.PlainDateTime.from(local).toZonedDateTime(timeZone).toString() : null));
	}

	/* Year and month */

	const months = Array.from({ length: 12 }, (_, i) =>
		Temporal.PlainDate.from({ year: 2000, month: i + 1, day: 1 }).toLocaleString(undefined, { month: 'long' })
	);

	function emitYearMonth(event: Event, year: string, month: string) {
		emit(event, () => (year && month ? Temporal.PlainYearMonth.from({ year: Number(year), month: Number(month) }).toString() : null));
	}

	/* Duration */

	const split = $derived(parsed ? splitDuration(parsed) : null);
	let chosenUnit = $state<DurationUnit>();
	const unit = $derived<DurationUnit>(chosenUnit ?? split?.unit ?? 'minutes');
	const allowsCalendarUnits = $derived(!!(schema._zod.def as { relativeTo?: unknown }).relativeTo || !schema._zod.def.checks?.length);
	const units = $derived<DurationUnit[]>(allowsCalendarUnits ? [...exactUnits, ...calendarUnits] : [...exactUnits]);

	function amountIn(durationUnit: DurationUnit): number | '' {
		if (!parsed) return '';
		if (split?.unit == durationUnit) return split.amount;
		try {
			return parsed.total({ unit: durationUnit });
		} catch {
			return '';
		}
	}

	function durationBound(which: 'minimum' | 'maximum', durationUnit: DurationUnit): number | undefined {
		const limit: Temporal.Duration | null = schema[which];
		if (!limit) return which == 'minimum' ? 0 : undefined;
		try {
			const total = limit.total({ unit: durationUnit });
			return which == 'minimum' ? Math.ceil(total) : Math.floor(total);
		} catch {
			return undefined;
		}
	}

	function emitDuration(event: Event, amount: string, durationUnit: DurationUnit) {
		emit(event, () => (amount === '' ? null : Temporal.Duration.from({ [durationUnit]: Number(amount) }).toString()));
	}
</script>

<div class={['TemporalInput', invalid && 'error']}>
	{#if kind == 'PlainDate'}
		<input
			{id}
			type="date"
			value={parsed?.toString({ calendarName: 'never' }) ?? ''}
			min={bound('minimum', date => date.toString({ calendarName: 'never' }))}
			max={bound('maximum', date => date.toString({ calendarName: 'never' }))}
			{required}
			{readonly}
			onchange={e => emit(e, () => inputValue(e) || null)}
		/>
	{:else if kind == 'PlainTime'}
		<input
			{id}
			type="time"
			step={parsed?.second ? 1 : 60}
			value={parsed ? inputText(parsed) : ''}
			min={bound('minimum', inputText)}
			max={bound('maximum', inputText)}
			{required}
			{readonly}
			onchange={e => emit(e, () => inputValue(e) || null)}
		/>
	{:else if kind == 'PlainDateTime'}
		<input
			{id}
			type="datetime-local"
			step={parsed?.second ? 1 : 60}
			value={parsed ? inputText(parsed) : ''}
			min={bound('minimum', inputText)}
			max={bound('maximum', inputText)}
			{required}
			{readonly}
			onchange={e => emit(e, () => inputValue(e) || null)}
		/>
	{:else if kind == 'Instant'}
		{const local = parsed ? (parsed as Temporal.Instant).toZonedDateTimeISO(deviceZone) : null}
		<input
			{id}
			type="datetime-local"
			step={local?.second ? 1 : 60}
			value={zonedText(local, deviceZone)}
			min={bound('minimum', (instant: Temporal.Instant) => zonedText(instant.toZonedDateTimeISO(deviceZone), deviceZone))}
			max={bound('maximum', (instant: Temporal.Instant) => zonedText(instant.toZonedDateTimeISO(deviceZone), deviceZone))}
			{required}
			{readonly}
			onchange={e =>
				emit(e, () => {
					const text = inputValue(e);
					return text ? Temporal.PlainDateTime.from(text).toZonedDateTime(deviceZone).toInstant().toString() : null;
				})}
		/>
		<span class="zone-name subtle" title={deviceZone}>{shortZoneName(deviceZone)}</span>
	{:else if kind == 'ZonedDateTime'}
		{const local = zonedText(parsed, zone)}
		<input
			{id}
			type="datetime-local"
			step={parsed?.second ? 1 : 60}
			value={local}
			{required}
			{readonly}
			onchange={e => emitZoned(e, inputValue(e), zone)}
		/>
		<select
			class="zone"
			value={zone}
			disabled={readonly}
			onchange={e => {
				chosenZone = inputValue(e);
				emitZoned(e, local, chosenZone);
			}}
		>
			{#if !timeZones.includes(zone)}
				<option value={zone}>{zone}</option>
			{/if}
			{#each groupedTimeZones() as { region, zones }}
				{#if region}
					<optgroup label={region.replaceAll('_', ' ')}>
						{#each zones as { id, label }}
							<option value={id}>{label}</option>
						{/each}
					</optgroup>
				{:else}
					{#each zones as { id, label }}
						<option value={id}>{label}</option>
					{/each}
				{/if}
			{/each}
		</select>
	{:else if kind == 'PlainYearMonth'}
		<select
			{id}
			value={parsed ? String(parsed.month) : ''}
			disabled={readonly}
			{required}
			onchange={e => emitYearMonth(e, (e.currentTarget.nextElementSibling as HTMLInputElement).value, inputValue(e))}
		>
			<option value="" disabled></option>
			{#each months as name, i}
				<option value={String(i + 1)}>{name}</option>
			{/each}
		</select>
		<input
			class="year"
			type="number"
			inputmode="numeric"
			step="1"
			value={parsed?.year ?? ''}
			min={schema.minimum?.year}
			max={schema.maximum?.year}
			{required}
			{readonly}
			onchange={e => emitYearMonth(e, inputValue(e), (e.currentTarget.previousElementSibling as HTMLSelectElement).value)}
		/>
	{:else if kind == 'Duration' && (split || !parsed)}
		<input
			{id}
			class="amount"
			type="number"
			inputmode="numeric"
			step="1"
			value={amountIn(unit)}
			min={durationBound('minimum', unit)}
			max={durationBound('maximum', unit)}
			{required}
			{readonly}
			onchange={e => emitDuration(e, inputValue(e), unit)}
		/>
		<select
			value={unit}
			disabled={readonly}
			onchange={e => {
				const amount = (e.currentTarget.previousElementSibling as HTMLInputElement).value;
				chosenUnit = inputValue(e) as DurationUnit;
				emitDuration(e, amount, chosenUnit);
			}}
		>
			{#each units as option}
				<option value={option}>{unitName(option, split?.amount ?? 2)}</option>
			{/each}
		</select>
	{:else if kind == 'Duration'}
		<input {id} type="text" value={parsed.toString()} {required} {readonly} onchange={e => emit(e, () => inputValue(e) || null)} />
	{/if}
</div>

<style>
	.TemporalInput {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5em;
		min-width: 0;

		> input {
			flex: 1 1 10em;
			min-width: 0;
		}

		> input.amount,
		> input.year {
			flex: 0 1 6em;
		}

		> select {
			flex: 0 1 auto;
			min-width: 0;
		}

		> select.zone {
			flex: 1 1 12em;
		}

		&.error > :where(input, select) {
			border-color: var(--fg-error);
		}
	}

	.zone-name {
		flex-shrink: 0;
	}
</style>
