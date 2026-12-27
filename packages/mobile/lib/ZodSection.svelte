<script lang="ts">
	import type { ZodPref } from '@axium/core';
	import * as forms from '@axium/client/forms';
	import { formContext, infoOf, type FormContext, type FormSchema } from '@axium/client/forms';
	import flask from '@axium/mobile/icons/regular/flask';
	import type * as locales from '@james-pre/locales';
	import { getContext } from 'svelte';
	import { getByString } from 'utilium';
	import Icon from './Icon.svelte';
	import ZodInput from './ZodInput.svelte';

	interface Props {
		schema: FormSchema;
		/** Where the value is in the form's value */
		path: string;
		label?: string;
		localeInfo?: locales.ZodInfo;
		/** Whether fields are ordered by key instead of by the schema */
		sort?: boolean;
		readonly?: boolean;
	}

	const { schema, path, label, localeInfo, sort, readonly }: Props = $props();

	const form = getContext<FormContext>(formContext);

	const toggle = $derived(label === undefined ? undefined : forms.sectionToggle(schema, path));

	/** Copied when a field changes, so everything depending on it is updated */
	const value = $derived.by((): Record<string, unknown> => {
		void form.revision;
		return { ...(path ? getByString<any, string>(form.rootValue, path) : form.rootValue) };
	});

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
			path={path ? `${path}.${key}` : key}
			schema={child}
			localeInfo={info}
			label={childLabel(key, child, info)}
			readonly={disabled || (!!requires && !meets(requires))}
		/>
	{/each}
{/snippet}

{#if label === undefined}
	<stackLayout class="ZodForm">{@render fields()}</stackLayout>
{:else if toggle || entries.length}
	<stackLayout class="ZodForm section">
		{#if toggle}
			<ZodInput path="{path}.enabled" schema={toggle} {label} {readonly} />
		{:else}
			<gridLayout rows="auto" columns="auto, auto" class="section-label">
				<label col="0" text={label} textWrap />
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
