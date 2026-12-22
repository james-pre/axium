<script lang="ts">
	import { monthNames } from '@axium/client/forms';
	import type { SigDateLike } from '@axium/contacts/common';
	import Select from '@axium/mobile/components/Select';
	import { text } from '@james-pre/locales';

	let {
		day = $bindable(),
		month = $bindable(),
		year = $bindable(),
		...rest
	}: Pick<SigDateLike, 'day' | 'month' | 'year'> & { [key: string]: unknown } = $props();

	const months = [{ value: null, label: text('contacts.mobile.month') }, ...monthNames().map((label, i) => ({ value: i + 1, label }))];

	/** The number in a field, or `null` when it is empty */
	function parsed(written: string): number | null {
		return written ? Number(written) : null;
	}
</script>

<gridLayout rows="auto" columns="*, 68, 84" {...rest}>
	<Select col="0" title={text('contacts.mobile.month')} options={months} value={month ?? null} onchange={value => (month = value)} />
	<textField
		col="1"
		marginLeft={8}
		text={String(day ?? '')}
		hint={text('contacts.mobile.day')}
		keyboardType="integer"
		maxLength={2}
		ontextChange={event => (day = parsed(event.value))}
	/>
	<textField
		col="2"
		marginLeft={8}
		text={String(year ?? '')}
		hint={text('contacts.mobile.year')}
		keyboardType="integer"
		maxLength={4}
		ontextChange={event => (year = parsed(event.value))}
	/>
</gridLayout>
