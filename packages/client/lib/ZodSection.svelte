<script lang="ts">
	import { text } from '@axium/client';
	import * as forms from '@axium/client/forms';
	import { formContext, infoOf, type FormContext, type FormSchema } from '@axium/client/forms';
	import type { ZodPref } from '@axium/core';
	import type * as locales from '@james-pre/locales';
	import { getContext } from 'svelte';
	import { getByString } from 'utilium';
	import Icon from './Icon.svelte';
	import ZodInput from './ZodInput.svelte';

	interface Props {
		schema: FormSchema;
		/** Where the value is in the form's value */
		path: string;
		/** Without a label, the fields are laid out separately from the ones around the section */
		label?: string;
		localeInfo?: locales.ZodInfo;
		/** Whether fields are ordered by key instead of by the schema */
		sort?: boolean;
	}

	const { schema, path, label, localeInfo, sort }: Props = $props();

	const form = getContext<FormContext>(formContext);

	const toggle = $derived(label === undefined ? undefined : forms.sectionToggle(schema, path));

	/** Copied when a field changes, so everything depending on it is updated */
	const value = $derived.by((): Record<string, unknown> => {
		void form.revision;
		return { ...(path ? getByString(form.rootValue, path) : form.rootValue) };
	});

	const meets = (requires: Record<string, readonly unknown[]>) => forms.meetsRequirements(schema, value, requires);
	const entries = $derived(forms.formEntries(schema, value, !!toggle, sort));
	const childInfo = (key: string, child: ZodPref) => forms.childInfo(schema, localeInfo, key, child);
	const childLabel = (key: string, child: ZodPref, info?: locales.ZodInfo) => forms.childLabel(schema, localeInfo, key, child, info);
</script>

{#snippet field(key: string, child: ZodPref)}
	{const info = childInfo(key, child)}
	<ZodInput path={path ? `${path}.${key}` : key} schema={child} localeInfo={info} label={childLabel(key, child, info)} />
{/snippet}

{#snippet fields()}
	{#each entries as [key, child] (key)}
		{const { requires, danger } = infoOf(child) ?? {}}
		{#if requires || danger}
			<fieldset class={['ZodForm-field', danger && 'danger']} disabled={requires && !meets(requires)}>
				{@render field(key, child)}
			</fieldset>
		{:else}
			{@render field(key, child)}
		{/if}
	{/each}
{/snippet}

{#if label === undefined}
	<div class="ZodForm">{@render fields()}</div>
{:else if toggle || entries.length}
	<fieldset class="ZodForm" disabled={toggle && !meets({ enabled: [true] })}>
		<legend>
			{#if toggle}
				<ZodInput path="{path}.enabled" schema={toggle} {label} />
			{:else}
				{label}
			{/if}
			{#if localeInfo?.experimental}<Icon
					i="regular/flask"
					class="ZodInput-experimental"
					title={text('ZodInput.experimental')}
				/>{/if}
			{#if localeInfo?.help}<span class="subtle">{text(localeInfo.help)}</span>{/if}
		</legend>
		{@render fields()}
	</fieldset>
{/if}

<style>
	.ZodForm {
		display: grid;
		grid-template-columns: fit-content(50%) minmax(0, 30em);
		align-items: center;
		gap: 0.75em 1.5em;
	}

	fieldset.ZodForm {
		display: contents;

		&:disabled {
			color: inherit;
			cursor: auto;

			> :not(legend) {
				color: var(--fg-disabled);
			}
		}
	}

	.ZodForm-field {
		display: contents;

		&.danger :global(:is(input, select, textarea, label.checkbox, .ZodInput-template)) {
			border-color: var(--fg-danger);
		}
	}

	legend {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		column-gap: 1em;
		grid-column: 1 / -1;
		margin-top: 0.75em;
		padding: 0;
		font-weight: bold;

		> .subtle {
			font-weight: normal;
		}

		> :global(.ZodInput) {
			display: flex;
			flex-direction: row-reverse;
			align-items: center;
			gap: 0.5em;
		}
	}
</style>
