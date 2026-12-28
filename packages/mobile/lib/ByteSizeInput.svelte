<script lang="ts">
	import { byteUnits, splitByteSize } from '@axium/client/forms';
	import Select from './Select.svelte';

	interface Props {
		value: unknown;
		readonly?: boolean;
		/** Shown above the units when picking one */
		title: string;
		/** Shown while there is no size */
		hint?: string;
		/** Called with the new value with its unit, or `null` once it is cleared */
		onchange(value: string | null): void;
	}

	type Unit = ReturnType<typeof splitByteSize>['unit'];

	const { value, readonly, title, hint, onchange }: Props = $props();

	const split = $derived(splitByteSize(value));

	/** Only used while there is no size, since a size has its own unit */
	let chosenUnit = $state<Unit>();
	const unit = $derived(Number(split.amount) ? split.unit : (chosenUnit ?? split.unit));

	/** Whether the text field is focused, which keeps what is typed until the field is left */
	let isEditing = false;
	let draft = $state('');
	$effect(() => {
		const { amount } = split;
		if (!isEditing) draft = amount;
	});

	function emit(typed: string, unit: Unit): void {
		chosenUnit = unit;
		if (Number.isNaN(Number(typed))) return;
		onchange(typed === '' ? null : `${Number(typed)} ${unit}`);
	}

	function changeAmount(typed: string): void {
		if (typed === draft) return;
		draft = typed;
		emit(typed, unit);
	}
</script>

<gridLayout rows="auto" columns="100, *" class="ByteSizeInput">
	<textField
		col="0"
		text={draft}
		hint={hint ?? ''}
		keyboardType="number"
		editable={!readonly}
		onfocus={() => (isEditing = true)}
		ontextChange={event => changeAmount(event.value)}
		onblur={() => {
			isEditing = false;
			draft = split.amount;
		}}
		marginRight={8}
	/>
	<Select
		col="1"
		{title}
		options={byteUnits(unit).map(option => ({ value: option, label: option }))}
		value={unit}
		isEnabled={!readonly}
		onchange={(option: Unit) => emit(draft, option)}
	/>
</gridLayout>
