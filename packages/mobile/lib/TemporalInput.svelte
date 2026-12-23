<script lang="ts">
	import type { ZodTemporalSchema } from '@axium/core';
	import * as forms from '@axium/client/forms';
	import { durationUnits, monthNames, parseTemporal, temporalKind, timeText, type DurationUnit } from '@axium/client/forms';
	import { timeZoneOptions, unitName } from '@axium/mobile/forms';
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
	const parsed = $derived(parseTemporal(schema, value));
	const deviceZone = Temporal.Now.timeZoneId();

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

	/** Whether a text field is focused, which keeps what is typed until the field is left */
	let isEditing = false;

	/* Year and month */

	const months = monthNames().map((label, i) => ({ value: i + 1, label }));

	let yearDraft = $state('');
	const savedYear = $derived(kind == 'PlainYearMonth' && parsed ? String(parsed.year) : '');
	$effect(() => {
		const year = savedYear;
		if (!isEditing) yearDraft = year;
	});

	function emitYearMonth(year: string, month: number | undefined): void {
		if (!year || !month) return;
		onchange(Temporal.PlainYearMonth.from({ year: Number(year), month }).toString());
	}

	function changeYear(year: string): void {
		if (year === yearDraft) return;
		yearDraft = year;
		emitYearMonth(year, parsed?.month);
	}

	/* Duration */

	const split = $derived(kind == 'Duration' && parsed ? forms.splitDuration(parsed) : null);
	let chosenUnit = $state<DurationUnit>();
	const isUnitUsable = $derived(!!chosenUnit && (!split || Number.isInteger(forms.durationAmount(parsed, chosenUnit))));
	const unit = $derived<DurationUnit>((isUnitUsable && chosenUnit) || (split?.unit ?? 'minutes'));
	const units = $derived(durationUnits(schema));

	let amountDraft = $state('');
	$effect(() => {
		const amount = amountIn(unit);
		if (!isEditing) amountDraft = amount;
	});

	function amountIn(durationUnit: DurationUnit): string {
		if (kind != 'Duration') return '';
		return String(forms.durationAmount(parsed, durationUnit) ?? '');
	}

	function emitDuration(amount: string, durationUnit: DurationUnit): void {
		if (!Number.isInteger(Number(amount))) return;
		onchange(amount === '' ? null : Temporal.Duration.from({ [durationUnit]: Number(amount) }).toString());
	}

	/** Keeps the unit while typing, which could otherwise change along with the amount. */
	function changeAmount(amount: string): void {
		if (amount === amountDraft) return;
		amountDraft = amount;
		chosenUnit = unit;
		emitDuration(amount, unit);
	}

	/** Takes durations with several units as soon as they are complete. */
	function changeDuration(typed: string): void {
		try {
			const duration = Temporal.Duration.from(typed);
			if (!forms.splitDuration(duration) && duration.toString() != parsed?.toString()) onchange(typed);
		} catch {
			// Incomplete durations are ignored
		}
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
				if (time) onchange(timeText(time));
				return;
			}
			case 'PlainDateTime': {
				const dateTime = await pickDateTime(
					parsed ?? undefined,
					dateBounds(limit => limit.toPlainDate())
				);
				if (dateTime) onchange(timeText(dateTime));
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
			text={yearDraft}
			keyboardType="integer"
			editable={!readonly}
			onfocus={() => (isEditing = true)}
			ontextChange={event => changeYear(event.value)}
			onblur={() => {
				isEditing = false;
				yearDraft = savedYear;
			}}
		/>
	</gridLayout>
{:else if kind == 'Duration' && (split || !parsed)}
	<gridLayout rows="auto" columns="100, *" class="TemporalInput duration">
		<textField
			col="0"
			text={amountDraft}
			keyboardType="number"
			editable={!readonly}
			onfocus={() => (isEditing = true)}
			ontextChange={event => changeAmount(event.value)}
			onblur={() => {
				isEditing = false;
				amountDraft = amountIn(unit);
			}}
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
	<textField
		text={parsed.toString()}
		editable={!readonly}
		ontextChange={event => changeDuration(event.value)}
		onblur={event => onchange(event.object.text || null)}
	/>
{:else}
	<stackLayout class="TemporalInput">
		<gridLayout rows="auto" columns="auto, *, auto" class="Select" opacity={readonly ? 0.5 : 1} ontap={() => !readonly && pick()}>
			<Icon col="0" icon={kind == 'PlainTime' ? clock : calendar} size={16} verticalAlignment="middle" marginRight={12} />
			<label col="1" text={shown || hint || ''} class={shown ? '' : 'subtle'} verticalAlignment="middle" />
			{#if kind == 'Instant'}
				<label col="2" class="subtle" text={shortZoneName(deviceZone)} verticalAlignment="middle" />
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
		vertical-align: middle;
	}
</style>
