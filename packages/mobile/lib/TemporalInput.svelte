<script lang="ts">
	import type { ZodTemporalSchema } from '@axium/core';
	import {
		calendarUnits,
		exactUnits,
		splitDuration,
		temporalKind,
		timeZoneOptions,
		unitName,
		type DurationUnit,
	} from '@axium/mobile/forms';
	import calendar from '@axium/mobile/icons/regular/calendar';
	import clock from '@axium/mobile/icons/regular/clock';
	import xmark from '@axium/mobile/icons/xmark';
	import { pickDate, pickDateTime, pickTime } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import Icon from './Icon.svelte';
	import Select from './Select.svelte';

	interface Props {
		schema: ZodTemporalSchema;
		value: unknown;
		readonly?: boolean;
		/** Whether the value can be cleared */
		optional?: boolean;
		hint?: string;
		/** Called with the new value as an RFC 9557 or ISO 8601 string, or `null` once it is cleared */
		onchange(value: string | null): void;
	}

	const { schema, value, readonly, optional, hint, onchange }: Props = $props();

	const kind = $derived(temporalKind(schema));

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

	function minuteText(time: Temporal.PlainDateTime | Temporal.PlainTime): string {
		return time.toString({ smallestUnit: time.second || time.millisecond ? 'second' : 'minute' });
	}

	function dateBounds(toDate: (limit: any) => Temporal.PlainDate) {
		return {
			minimum: schema.minimum ? toDate(schema.minimum) : null,
			maximum: schema.maximum ? toDate(schema.maximum) : null,
		};
	}

	/* Zoned date and time */

	let chosenZone = $state<string>();
	const zone = $derived(chosenZone ?? (kind == 'ZonedDateTime' ? parsed?.timeZoneId : null) ?? deviceZone);

	function emitZoned(local: Temporal.PlainDateTime | null, timeZone: string): void {
		onchange(local ? local.toZonedDateTime(timeZone).toString() : null);
	}

	/* Year and month */

	const months = Array.from({ length: 12 }, (_, i) => ({
		value: i + 1,
		label: Temporal.PlainDate.from({ year: 2000, month: i + 1, day: 1 }).toLocaleString(undefined, { month: 'long' }),
	}));

	let yearDraft = $state('');
	$effect(() => {
		yearDraft = kind == 'PlainYearMonth' && parsed ? String(parsed.year) : '';
	});

	function emitYearMonth(year: string, month: number | undefined): void {
		if (!year || !month) return;
		onchange(Temporal.PlainYearMonth.from({ year: Number(year), month }).toString());
	}

	/* Duration */

	const split = $derived(kind == 'Duration' && parsed ? splitDuration(parsed) : null);
	let chosenUnit = $state<DurationUnit>();
	const unit = $derived<DurationUnit>(chosenUnit ?? split?.unit ?? 'minutes');
	const allowsCalendarUnits = $derived(!!(schema._zod.def as { relativeTo?: unknown }).relativeTo || !schema._zod.def.checks?.length);
	const units = $derived<DurationUnit[]>(allowsCalendarUnits ? [...exactUnits, ...calendarUnits] : [...exactUnits]);

	let amountDraft = $state('');
	$effect(() => {
		amountDraft = amountIn(unit);
	});

	function amountIn(durationUnit: DurationUnit): string {
		if (!parsed || kind != 'Duration') return '';
		if (split?.unit == durationUnit) return String(split.amount);
		try {
			return String(parsed.total({ unit: durationUnit }));
		} catch {
			return '';
		}
	}

	function emitDuration(amount: string, durationUnit: DurationUnit): void {
		onchange(amount === '' ? null : Temporal.Duration.from({ [durationUnit]: Number(amount) }).toString());
	}

	/* Text for the tappable pickers */

	const shown = $derived.by((): string => {
		if (!parsed) return '';
		switch (kind) {
			case 'PlainDate':
				return parsed.toLocaleString(undefined, { dateStyle: 'medium' });
			case 'PlainTime':
				return parsed.toLocaleString(undefined, { timeStyle: 'short' });
			case 'PlainDateTime':
				return parsed.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
			case 'Instant':
				return parsed.toZonedDateTimeISO(deviceZone).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
			case 'ZonedDateTime':
				return parsed.withTimeZone(zone).toPlainDateTime().toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
			default:
				return parsed.toString();
		}
	});

	async function pick(): Promise<void> {
		switch (kind) {
			case 'PlainDate': {
				const date = await pickDate(
					parsed ?? undefined,
					dateBounds(limit => limit)
				);
				if (date) onchange(date.toString());
				return;
			}
			case 'PlainTime': {
				const time = await pickTime(parsed ?? undefined);
				if (time) onchange(minuteText(time));
				return;
			}
			case 'PlainDateTime': {
				const dateTime = await pickDateTime(
					parsed ?? undefined,
					dateBounds(limit => limit.toPlainDate())
				);
				if (dateTime) onchange(minuteText(dateTime));
				return;
			}
			case 'Instant': {
				const local = parsed?.toZonedDateTimeISO(deviceZone).toPlainDateTime();
				const bounds = dateBounds((limit: Temporal.Instant) => limit.toZonedDateTimeISO(deviceZone).toPlainDate());
				const dateTime = await pickDateTime(local, bounds);
				if (dateTime) onchange(dateTime.toZonedDateTime(deviceZone).toInstant().toString());
				return;
			}
			case 'ZonedDateTime': {
				const local = parsed?.withTimeZone(zone).toPlainDateTime();
				const dateTime = await pickDateTime(local);
				if (dateTime) emitZoned(dateTime, zone);
				return;
			}
		}
	}

	function shortZoneName(timeZone: string): string {
		return Temporal.Now.zonedDateTimeISO(timeZone).toLocaleString(undefined, { timeZoneName: 'short' }).split(' ').at(-1) ?? timeZone;
	}
</script>

{#if kind == 'PlainYearMonth'}
	<gridLayout rows="auto" columns="*, 100" class="TemporalInput">
		<Select
			col="0"
			title={hint ?? ''}
			options={months}
			value={parsed?.month}
			isEnabled={!readonly}
			onchange={(month: number) => emitYearMonth(yearDraft || String(Temporal.Now.plainDateISO().year), month)}
		/>
		<textField
			col="1"
			class="year"
			bind:text={yearDraft}
			keyboardType="integer"
			editable={!readonly}
			onblur={() => emitYearMonth(yearDraft, parsed?.month)}
			onreturnPress={() => emitYearMonth(yearDraft, parsed?.month)}
		/>
	</gridLayout>
{:else if kind == 'Duration' && (split || !parsed)}
	<gridLayout rows="auto" columns="100, *" class="TemporalInput duration">
		<textField
			col="0"
			bind:text={amountDraft}
			keyboardType="number"
			editable={!readonly}
			onblur={() => emitDuration(amountDraft, unit)}
			onreturnPress={() => emitDuration(amountDraft, unit)}
		/>
		<Select
			col="1"
			title={hint ?? ''}
			options={units.map(option => ({ value: option, label: unitName(option, split?.amount ?? 2) }))}
			value={unit}
			isEnabled={!readonly}
			onchange={(option: DurationUnit) => {
				chosenUnit = option;
				emitDuration(amountDraft, option);
			}}
		/>
	</gridLayout>
{:else if kind == 'Duration'}
	<textField text={parsed.toString()} editable={!readonly} onblur={event => onchange(event.object.text || null)} />
{:else}
	<stackLayout class="TemporalInput">
		<gridLayout rows="auto" columns="auto, *, auto" class="Select" opacity={readonly ? 0.5 : 1} ontap={() => !readonly && pick()}>
			<Icon col="0" icon={kind == 'PlainTime' ? clock : calendar} size={16} verticalAlignment="center" marginRight={12} />
			<label col="1" text={shown || hint || ''} class={shown ? '' : 'subtle'} verticalAlignment="center" />
			{#if kind == 'Instant'}
				<label col="2" class="subtle" text={shortZoneName(deviceZone)} verticalAlignment="center" />
			{:else if parsed && optional && !readonly}
				<stackLayout col="2" class="clear" ontap={() => onchange(null)}>
					<Icon icon={xmark} size={14} />
				</stackLayout>
			{/if}
		</gridLayout>
		{#if kind == 'ZonedDateTime'}
			<Select
				title={text('mobile.forms.time_zone')}
				options={timeZoneOptions()}
				value={zone}
				isEnabled={!readonly}
				onchange={(timeZone: string) => {
					chosenZone = timeZone;
					emitZoned(parsed?.withTimeZone(zone).toPlainDateTime() ?? null, timeZone);
				}}
				marginTop={8}
			/>
		{/if}
	</stackLayout>
{/if}

<style>
	.year {
		margin-left: 8;
	}

	.duration > TextField {
		margin-right: 8;
	}

	.clear {
		padding: 0 4 0 12;
		vertical-alignment: center;
	}
</style>
