<script lang="ts">
	import type { ZodPref } from '@axium/core';
	import * as locales from '@james-pre/locales';
	import { text } from '@james-pre/locales';
	import { closeModal } from '@nativescript-community/svelte-native';
	import ZodForm from './ZodForm.svelte';

	const {
		title,
		schema,
		initial = {},
		submitText,
		localeInfo,
	}: {
		title: string;
		schema: Extract<ZodPref, { type: 'object' }>;
		initial?: Record<string, unknown>;
		submitText: string;
		localeInfo?: locales.ZodInfo;
	} = $props();

	let value = $state<Record<string, unknown>>({ ...initial }),
		error = $state<string | null>(null);

	function submit(): void {
		const result = schema.safeParse(value);
		if (!result.success) {
			error = result.error.issues.map(issue => `${issue.path.join('.')}: ${issue.message}`).join('\n');
			return;
		}
		closeModal({ value: result.data });
	}
</script>

<stackLayout class="FormDialog" verticalAlignment="top">
	<label class="title" text={title} textWrap={true} />
	<ZodForm bind:rootValue={value} {schema} {localeInfo} updateValue={() => (error = null)} />
	{#if error}
		<label class="error" text={error} textWrap={true} />
	{/if}
	<gridLayout rows="auto" columns="*, auto, auto" class="actions">
		<button col="1" class="secondary" text={text('generic.cancel')} ontap={() => closeModal(undefined)} />
		<button col="2" text={submitText} ontap={submit} />
	</gridLayout>
</stackLayout>

<style>
	.FormDialog {
		background-color: var(--bg-menu);
		padding: 24;
		width: 320;
	}

	.title {
		margin-bottom: 8;
	}

	.actions {
		margin-top: 16;
	}

	.actions > button {
		margin-left: 8;
	}
</style>
