<script lang="ts">
	import { text } from '@axium/client';
	import { FormDialog, ZodForm } from '@axium/client/components';
	import { filterForm, newFilter, parseFilter } from '@axium/email/client';
	import type { Filter, Label } from '@axium/email/common';

	const {
		filter = newFilter(),
		labels,
		onsave,
		onclose,
	}: {
		/** Not set for a new filter */
		filter?: Filter;
		labels: Label[];
		onsave(filter: Filter): Promise<unknown>;
		onclose(): unknown;
	} = $props();

	const id = $props.id();

	const schema = $derived(filterForm(labels));

	let dialog = $state<HTMLDialogElement>();
	let draft = $state({ conditions: filter, actions: filter });

	$effect(() => dialog?.showModal());

	async function submit() {
		const { conditions, actions } = schema.parse($state.snapshot(draft));
		await onsave(parseFilter({ id: filter.id, labels: [], ...conditions, ...actions }));
	}
</script>

<FormDialog bind:dialog {submit} submitText={text('email.settings.save')} cancel={onclose}>
	<ZodForm bind:rootValue={draft} {schema} idPrefix={id} updateValue={() => {}} />
</FormDialog>
