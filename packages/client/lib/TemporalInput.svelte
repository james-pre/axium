<script lang="ts" module>
	import { timeZones, type ZodTemporalSchema } from '@axium/core';
	import * as forms from '@axium/client/forms';
	import {
		durationUnits,
		groupedTimeZones,
		monthNames,
		parseTemporal,
		temporalKind,
		timeText,
		type DurationUnit,
	} from '@axium/client/forms';

	/** The localized name of a duration unit, pluralized for `amount` */
	function unitName(unit: DurationUnit, amount: number): string {
		const format = new Intl.NumberFormat(undefined, { style: 'unit', unit: unit.slice(0, -1), unitDisplay: 'long' });
		return format.formatToParts(amount).find(part => part.type == 'unit')?.value ?? unit;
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

	const kind = $derived(temporalKind(schema));
	const parsed = $derived(parseTemporal(schema, value));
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
		return zoned ? timeText(zoned.withTimeZone(timeZone).toPlainDateTime()) : '';
	}

	function emitZoned(event: Event, local: string, timeZone: string) {
		emit(event, () => (local ? Temporal.PlainDateTime.from(local).toZonedDateTime(timeZone).toString() : null));
	}

	/* Year and month */

	const months = monthNames();

	function emitYearMonth(event: Event, year: string, month: string) {
		emit(event, () => (year && month ? Temporal.PlainYearMonth.from({ year: Number(year), month: Number(month) }).toString() : null));
	}

	/* Duration */

	const split = $derived(parsed ? forms.splitDuration(parsed) : null);
	let chosenUnit = $state<DurationUnit>();
	const unit = $derived<DurationUnit>(chosenUnit ?? split?.unit ?? 'minutes');
	const units = $derived(durationUnits(schema));

	const amountIn = (durationUnit: DurationUnit) => forms.durationAmount(parsed, durationUnit) ?? '';
	const durationBound = (which: 'minimum' | 'maximum', durationUnit: DurationUnit) => forms.durationBound(schema, which, durationUnit);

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
			value={parsed ? timeText(parsed) : ''}
			min={bound('minimum', timeText)}
			max={bound('maximum', timeText)}
			{required}
			{readonly}
			onchange={e => emit(e, () => inputValue(e) || null)}
		/>
	{:else if kind == 'PlainDateTime'}
		<input
			{id}
			type="datetime-local"
			step={parsed?.second ? 1 : 60}
			value={parsed ? timeText(parsed) : ''}
			min={bound('minimum', timeText)}
			max={bound('maximum', timeText)}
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
