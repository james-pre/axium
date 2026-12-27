<script lang="ts">
	import { preferences, text } from '@axium/client';
	import type { ZodObject } from 'zod';
	import ZodForm from './ZodForm.svelte';

	const {
		userId,
		appId,
		schema,
		_parentDialog,
		onsave,
	}: {
		userId: string;
		appId: string;
		schema: ZodObject;
		_parentDialog?: HTMLDialogElement;
		onsave?(preferences: object): void;
	} = $props();

	let saved = $state.raw(await preferences.get(userId, appId));

	async function save(value: object) {
		saved = await preferences.set(userId, appId, value);
		onsave?.(saved);
		_parentDialog?.close();
	}
</script>

<h2>{text('AppPreferences.title', { name: text(`app_name.${appId}`) })}</h2>

<ZodForm
	manual
	rootValue={saved}
	{schema}
	idPrefix="{appId}-preferences"
	updateValue={save}
	cancel={_parentDialog && (() => _parentDialog.close())}
/>
