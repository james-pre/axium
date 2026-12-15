<script lang="ts">
	import type { SecretInfo, ZodPref } from '@axium/core';
	import { text } from '@axium/client';
	import * as forms from '@axium/client/forms';
	import { infoOf, secretsContext, type FormSchema, type SecretsGetter } from '@axium/client/forms';
	import * as locales from '@james-pre/locales';
	import { getContext, setContext } from 'svelte';
	import { getByString } from 'utilium';
	import Icon from './Icon.svelte';
	import ZodInput from './ZodInput.svelte';

	interface Props {
		rootValue: any;
		schema: FormSchema;
		/** May return a promise, which secret fields wait on to report errors */
		updateValue(value: any): unknown;
		idPrefix?: string;
		/** Where the value is in `rootValue`, which renders the form as a section when set */
		path?: string;
		label?: string;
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
		idPrefix,
		path = '',
		label,
		localeInfo = locales.zod.get(schema),
		sort,
		secrets,
	}: Props = $props();

	const parentSecrets = getContext<SecretsGetter | undefined>(secretsContext);
	setContext<SecretsGetter>(secretsContext, () => secrets ?? parentSecrets?.());

	const toggle = $derived(forms.sectionToggle(schema, path));

	function valueAt(root: any): Record<string, unknown> {
		return { ...(path ? getByString(root, path) : root) };
	}

	/** A copy of this object's value, replaced when a field changes since `rootValue` may not be deeply reactive */
	let value = $derived(valueAt(rootValue));

	function update(root: any): unknown {
		value = valueAt(root);
		return updateValue(root);
	}

	const meets = (requires: Record<string, readonly unknown[]>) => forms.meetsRequirements(schema, value, requires);
	const entries = $derived(forms.formEntries(schema, value, !!toggle, sort));
	const childInfo = (key: string, child: ZodPref) => forms.childInfo(schema, localeInfo, key, child);
	const childLabel = (key: string, child: ZodPref, info?: locales.ZodInfo) => forms.childLabel(schema, localeInfo, key, child, info);
</script>

{#snippet field(key: string, child: ZodPref)}
	{const info = childInfo(key, child)}
	<ZodInput
		bind:rootValue
		updateValue={update}
		{idPrefix}
		path={path ? `${path}.${key}` : key}
		schema={child}
		localeInfo={info}
		label={childLabel(key, child, info)}
	/>
{/snippet}

{#snippet fields()}
	{#each entries as [key, child] (key)}
		{const requires = infoOf(child)?.requires}
		{#if requires}
			<fieldset class="ZodForm-requires" disabled={!meets(requires)}>{@render field(key, child)}</fieldset>
		{:else}
			{@render field(key, child)}
		{/if}
	{/each}
{/snippet}

{#if !path}
	<div class="ZodForm">{@render fields()}</div>
{:else if toggle || entries.length}
	<fieldset class="ZodForm" disabled={toggle && !meets({ enabled: [true] })}>
		<legend>
			{#if toggle}
				<ZodInput bind:rootValue updateValue={update} {idPrefix} path="{path}.enabled" schema={toggle} {label} />
			{:else}
				{label}
			{/if}
			{#if localeInfo?.experimental}<Icon
					i="regular/flask"
					class="ZodInput-experimental"
					title={text('ZodInput.experimental')}
				/>{/if}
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
		grid-column: 1 / -1;
		grid-template-columns: subgrid;
		margin: 0.75em 0 0;
		padding: 0;
		border: none;
		min-width: 0;

		&:disabled {
			color: inherit;
			cursor: auto;

			> :not(legend) {
				color: var(--fg-disabled);
			}
		}
	}

	.ZodForm-requires {
		display: contents;
	}

	legend {
		display: flex;
		align-items: center;
		padding: 0 0 0.75em;
		font-weight: bold;

		> :global(.ZodInput) {
			display: flex;
			flex-direction: row-reverse;
			align-items: center;
			gap: 0.5em;
		}
	}
</style>
