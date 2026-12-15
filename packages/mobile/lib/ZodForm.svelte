<script lang="ts">
	import type { SecretInfo, ZodPref } from '@axium/core';
	import * as forms from '@axium/client/forms';
	import { infoOf, secretsContext, type FormSchema, type SecretsGetter } from '@axium/client/forms';
	import flask from '@axium/mobile/icons/regular/flask';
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
		/** Where the value is in `rootValue`, which renders the form as a section when set */
		path?: string;
		label?: string;
		localeInfo?: locales.ZodInfo;
		/** Whether fields are ordered by key instead of by the schema */
		sort?: boolean;
		/** Information about secret fields, keyed by path */
		secrets?: Record<string, SecretInfo>;
		readonly?: boolean;
	}

	let {
		rootValue = $bindable(),
		schema,
		updateValue,
		path = '',
		label,
		localeInfo = locales.zod.get(schema),
		sort,
		secrets,
		readonly,
	}: Props = $props();

	const parentSecrets = getContext<SecretsGetter | undefined>(secretsContext);
	setContext<SecretsGetter>(secretsContext, () => secrets ?? parentSecrets?.());

	const toggle = $derived(forms.sectionToggle(schema, path));

	function valueAt(root: any): Record<string, unknown> {
		return { ...(path ? getByString<any, string>(root, path) : root) };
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

	const disabled = $derived(readonly || (!!toggle && !meets({ enabled: [true] })));
</script>

{#snippet fields()}
	{#each entries as [key, child] (key)}
		{const info = childInfo(key, child),
			requires = infoOf(child)?.requires}
		<ZodInput
			bind:rootValue
			updateValue={update}
			path={path ? `${path}.${key}` : key}
			schema={child}
			localeInfo={info}
			label={childLabel(key, child, info)}
			readonly={disabled || (!!requires && !meets(requires))}
		/>
	{/each}
{/snippet}

{#if !path}
	<stackLayout class="ZodForm">{@render fields()}</stackLayout>
{:else if toggle || entries.length}
	<stackLayout class="ZodForm section">
		{#if toggle}
			<ZodInput bind:rootValue updateValue={update} path="{path}.enabled" schema={toggle} {label} {readonly} />
		{:else}
			<gridLayout rows="auto" columns="auto, auto" class="section-label">
				<label col="0" text={label} textWrap={true} />
				{#if localeInfo?.experimental}
					<Icon col="1" icon={flask} size={14} marginLeft={6} verticalAlignment="middle" />
				{/if}
			</gridLayout>
		{/if}
		<stackLayout class="section-fields" opacity={disabled && !readonly ? 0.5 : 1}>{@render fields()}</stackLayout>
	</stackLayout>
{/if}

<style>
	.section {
		margin-top: 12;
	}

	.section-label {
		font-weight: bold;
		padding: 4 0;
	}

	.section-fields {
		padding-left: 12;
		border-left-width: 2;
		border-left-color: var(--bg-alt);
	}
</style>
