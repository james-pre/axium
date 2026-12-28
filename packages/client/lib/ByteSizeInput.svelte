<script lang="ts">
	import { byteUnits, splitByteSize } from '@axium/client/forms';
	import type { ByteUnit } from '@james-pre/byte-size';
	import type { ZodByteSize } from '@james-pre/byte-size/zod';

	interface Props {
		id?: string;
		schema: ZodByteSize;
		value: unknown;
		required?: boolean;
		readonly?: boolean;
		invalid?: boolean;
		placeholder?: string;
		/** Called with the new value with its unit, or `null` once it is emptied */
		onchange(value: string | null, event: Event): void;
	}

	let { id, schema, value, required, readonly, invalid, placeholder, onchange }: Props = $props();

	const split = $derived(splitByteSize(value));
	const amount = $derived(split.amount);

	/** Only used while there is no size, since a size has its own unit */
	let chosenUnit = $state<ByteUnit>();
	const unit = $derived(Number(amount) ? split.unit : (chosenUnit ?? split.unit));

	function emit(event: Event, typed: string, unit: ByteUnit) {
		chosenUnit = unit;
		onchange(typed === '' ? null : `${Number(typed)} ${unit}`, event);
	}
</script>

<div class={['ByteSizeInput', invalid && 'error']}>
	<input
		{id}
		type="number"
		inputmode="decimal"
		step="any"
		value={amount}
		min={schema.minimum?.total(unit) ?? 0}
		max={schema.maximum?.total(unit)}
		{required}
		{placeholder}
		{readonly}
		onchange={e => emit(e, e.currentTarget.value, unit)}
	/>
	<select
		value={unit}
		disabled={readonly}
		onchange={e => emit(e, (e.currentTarget.previousElementSibling as HTMLInputElement).value, e.currentTarget.value as ByteUnit)}
	>
		{#each byteUnits(unit) as option}
			<option value={option}>{option}</option>
		{/each}
	</select>
</div>

<style>
	.ByteSizeInput {
		display: flex;
		align-items: center;
		gap: 0.5em;
		min-width: 0;

		> input {
			flex: 0 1 6em;
			min-width: 0;
		}

		&.error > :where(input, select) {
			border-color: var(--fg-error);
		}
	}
</style>
