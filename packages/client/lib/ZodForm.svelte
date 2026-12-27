<script lang="ts">
	import { text } from '@axium/client';
	import * as forms from '@axium/client/forms';
	import { formContext, type FieldChange, type FormContext, type FormSchema } from '@axium/client/forms';
	import type { SecretInfo } from '@axium/core';
	import * as locales from '@james-pre/locales';
	import { setContext } from 'svelte';
	import { deepClone } from 'utilium';
	import { toast } from './toast.js';
	import ZodSection from './ZodSection.svelte';

	interface Props {
		rootValue: any;
		schema: FormSchema;
		/**
		 * May return a promise, which secret fields wait on to report errors.
		 * With `manual`, this is called when the form is saved and has to replace `rootValue`.
		 */
		updateValue(value: any, changes: FieldChange[]): unknown;
		/** Whether changes are kept until they are saved or reset with buttons, instead of being saved right away */
		manual?: boolean;
		/** For manual forms in dialogs, called after the form is reset by a cancel button that replaces the reset button */
		cancel?(): unknown;
		idPrefix?: string;
		localeInfo?: locales.ZodInfo;
		/** Whether fields are ordered by key instead of by the schema */
		sort?: boolean;
		/** Information about secret fields, keyed by path */
		secrets?: Record<string, SecretInfo>;
	}

	let {
		rootValue = $bindable(),
		schema,
		updateValue,
		manual,
		cancel,
		idPrefix,
		localeInfo = locales.zod.get(schema),
		sort,
		secrets,
	}: Props = $props();

	/** What the fields edit, which is separate from `rootValue` until the form is saved when `manual` is set */
	let draft = $derived(manual ? deepClone(rootValue) : rootValue);

	let changes = $derived<FieldChange[]>(manual ? forms.changedFields(schema, rootValue, draft) : []);

	let revision = $state(0),
		saving = $state(false);

	setContext<FormContext>(formContext, {
		get rootValue() {
			return draft;
		},
		get revision() {
			return revision;
		},
		get idPrefix() {
			return idPrefix;
		},
		get secrets() {
			return secrets;
		},
		get manual() {
			return manual;
		},
		update() {
			revision++;
			if (!manual) return updateValue(draft, []);
			changes = forms.changedFields(schema, rootValue, draft);
		},
	});

	function reset() {
		draft = deepClone(rootValue);
		cancel?.();
	}

	async function onsubmit(event: SubmitEvent) {
		// Submitting a dialog inside the form also gets here
		if (event.target !== event.currentTarget) return;
		event.preventDefault();
		if (!changes.length || saving) return;

		saving = true;
		try {
			await updateValue(draft, changes);
			void toast('success', text('ZodForm.saved'));
		} catch (error) {
			void toast('error', error);
		} finally {
			saving = false;
		}
	}
</script>

{#if manual}
	<form {onsubmit}>
		<ZodSection {schema} path="" {localeInfo} {sort} />
		<div class={['ZodForm-actions', !cancel && 'floating', changes.length && 'changed']}>
			<button type="button" disabled={saving} onclick={reset}>{text(cancel ? 'generic.cancel' : 'ZodForm.reset')}</button>
			<button type="submit" class={[changes.some(change => change.danger) && 'danger']} disabled={!changes.length || saving}>
				{text('ZodForm.save')}
			</button>
		</div>
	</form>
{:else}
	<ZodSection {schema} path="" {localeInfo} {sort} />
{/if}

<style>
	form {
		container-type: inline-size;
	}

	.ZodForm-actions {
		display: flex;
		gap: 1em;
		width: fit-content;
		margin: 1em 0 0 auto;
	}

	.floating {
		position: sticky;
		bottom: var(--bottom-bar-height, 0px);
	}

	/* There isn't enough space next to the fields, so this covers them */
	@container (width < 70em) {
		.floating {
			justify-content: flex-end;
			width: auto;
			margin-left: 0;
			padding: 0.75em;
			border: var(--border-elevated);
			border-radius: 1em;
			background-color: var(--bg-elevated);
			transition:
				opacity 0.15s,
				translate 0.15s,
				visibility 0.15s;
		}

		/* Inputs with invalid text don't count as changed, but can still be reset */
		form:not(:has(:global(:is(input, select, textarea):invalid:not(dialog *)))) > .floating:not(.changed) {
			visibility: hidden;
			opacity: 0;
			translate: 0 0.5em;
		}
	}
</style>
