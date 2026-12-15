<script lang="ts">
	import type { SecretInfo, ZodPref } from '@axium/core';
	import { infoOf, isAvailable, isSection, secretsContext, unwrap, type SecretsGetter } from '@axium/mobile/forms';
	import flask from '@axium/mobile/icons/regular/flask';
	import * as locales from '@james-pre/locales';
	import { text } from '@james-pre/locales';
	import { getContext, setContext } from 'svelte';
	import { getByString } from 'utilium';
	import Icon from './Icon.svelte';
	import ZodInput from './ZodInput.svelte';

	interface Props {
		rootValue: any;
		schema: Extract<ZodPref, { type: 'object' | 'record' }>;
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

	/** A section's `enabled` field, which disables the rest of the section when false */
	const toggle = $derived.by((): ZodPref | undefined => {
		if (!path || schema.type != 'object') return;
		const field: ZodPref | undefined = schema.shape.enabled;
		if (field && unwrap(field).type == 'boolean') return field;
	});

	function valueAt(root: any): Record<string, unknown> {
		return { ...(path ? getByString<any, string>(root, path) : root) };
	}

	/** A copy of this object's value, replaced when a field changes since `rootValue` may not be deeply reactive */
	let value = $derived(valueAt(rootValue));

	function update(root: any): unknown {
		value = valueAt(root);
		return updateValue(root);
	}

	/** Whether each sibling field named in `requires` has one of the values it lists */
	function meets(requires: Record<string, readonly unknown[]>): boolean {
		if (schema.type != 'object') return true;
		return Object.entries(requires).every(([key, allowed]) => {
			const field: ZodPref | undefined = schema.shape[key];
			return !field || allowed.includes(field.safeParse(value[key]).data);
		});
	}

	const entries = $derived.by((): [string, ZodPref][] => {
		if (schema.type == 'record') return Object.keys(value).map(key => [key, schema.valueType as ZodPref]);

		const visible = Object.entries<ZodPref>(schema.shape).filter(([key, child]) => !(toggle && key == 'enabled') && isAvailable(child));
		if (sort) visible.sort(([a], [b]) => a.localeCompare(b));
		return [...visible.filter(([, child]) => !isSection(child)), ...visible.filter(([, child]) => isSection(child))];
	});

	/** A field's translation metadata, where sections without their own prefix nest under this form's prefix */
	function childInfo(key: string, child: ZodPref): locales.ZodInfo | undefined {
		const info = infoOf(child);
		if (schema.type == 'record' || !isSection(child) || info?.prefix || !localeInfo?.prefix) return info;
		return { ...info, prefix: `${localeInfo.prefix}.${key}` };
	}

	/** Sections are titled by the `$title` key under their prefix, or by their key when it is missing */
	function childLabel(key: string, child: ZodPref, info?: locales.ZodInfo): string | undefined {
		if (schema.type == 'record') return key;
		if (info?.key) return;
		if (info?.prefix && isSection(child)) return text(`${info.prefix}.$title`, { $default: key });
		return localeInfo?.prefix ? text(`${localeInfo.prefix}.${key}`, { $default: key }) : key;
	}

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
					<Icon col="1" icon={flask} size={14} marginLeft={6} verticalAlignment="center" />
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
