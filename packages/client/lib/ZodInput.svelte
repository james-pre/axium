<script lang="ts">
	import { text, type ReplacementOptions } from '@axium/client';
	import { zIsTemporal, type ZodPref } from '@axium/core';
	import feature from '@axium/core/features';
	import * as locales from '@james-pre/locales';
	import { getContext } from 'svelte';
	import type { HTMLInputAttributes } from 'svelte/elements';
	import { getByString, pick, setByString } from 'utilium';
	import { prettifyError, type z } from 'zod';
	import Icon from './Icon.svelte';
	import Secret from './Secret.svelte';
	import TemporalInput from './TemporalInput.svelte';
	import ZodForm, { secretsContext, type SecretsGetter } from './ZodForm.svelte';
	import ZodInput from './ZodInput.svelte';

	interface Props {
		idPrefix?: string;
		localeInfo?: locales.ZodInfo;
		rootValue: any;
		path: string;
		label?: string;
		schema: ZodPref;
		_parseSchema?: ZodPref;
		defaultValue?: any;
		optional?: boolean;
		/** What an emptied optional field is set to; `undefined` removes it */
		empty?: null;
		readonly?: boolean;
		noLabel?: boolean | 'placeholder';
		updateValue(value: any): unknown;
	}

	let { rootValue = $bindable(), ...props }: Props = $props();

	let {
		label,
		path,
		schema,
		_parseSchema = schema,
		optional,
		empty,
		readonly,
		defaultValue,
		idPrefix,
		updateValue,
		noLabel,
		localeInfo = locales.zod.get(schema),
	} = props;

	const id = (idPrefix ? idPrefix + ':' : '') + path.replaceAll(' ', '_');

	const secrets = getContext<SecretsGetter | undefined>(secretsContext);

	let value = $state<any>(getByString(rootValue, path));

	let lastRoot = rootValue;
	$effect(() => {
		if (rootValue === lastRoot) return;
		lastRoot = rootValue;
		value = getByString(rootValue, path);
	});

	let error = $state();

	/** A date as `<input type="date">` expects it, in this device's time zone */
	function dateAttr(date: Date | null): string | null {
		if (!date) return null;
		return date.toTemporalInstant().toZonedDateTimeISO(Temporal.Now.timeZoneId()).toPlainDate().toString({ calendarName: 'never' });
	}

	/** Temporal values are compared as strings, since comparing them with `==` throws */
	function equal(a: unknown, b: unknown): boolean {
		if (!zIsTemporal(schema)) return a == b;
		return a !== null && a !== undefined && b !== null && b !== undefined && String(a) == String(b);
	}

	function onchange(e: Event) {
		if (optional && (value === '' || value === null || value === undefined)) {
			error = null;
			if (getByString(rootValue, path) === empty) return;
			if (empty === null) setByString(rootValue, path, null);
			else removeValue();
			updateValue(rootValue);
			return;
		}

		let val;

		try {
			val = schema.parse(value);
			error = null;
		} catch (e: any) {
			error = prettifyError(e);
			return;
		}

		if (e instanceof KeyboardEvent && e.key !== 'Enter') return;

		const oldValue = getByString(rootValue, path);
		if (equal(val, oldValue)) return;

		if (equal(defaultValue, val)) removeValue();
		else setByString(rootValue, path, val);

		updateValue(rootValue);
	}

	function removeValue() {
		const parts = path.split('.');
		const prop = parts.pop()!;
		delete getByString<Record<string, any>>(rootValue, parts.join('.'))![prop];
	}

	/** Sends a new secret, then drops it from `rootValue` so later updates don't send it again */
	async function saveSecret(secret: string) {
		const result = schema.safeParse(secret);
		if (!result.success) throw prettifyError(result.error);

		setByString(rootValue, path, result.data);
		try {
			await updateValue(rootValue);
		} finally {
			removeValue();
		}
	}

	const oninput = onchange;

	function isSchemaPart(part: unknown): part is z.core.$ZodType {
		return typeof part == 'object' && part !== null;
	}

	/** Splits a template literal into the values of its parts, using defaults when it does not match. */
	function splitTemplate(parts: readonly unknown[], template: unknown): string[] {
		const sources = parts.map((part, i) =>
			isSchemaPart(part)
				? `(?<part${i}>${part._zod.pattern?.source.replace(/^\^|\$$/g, '') ?? '.*'})`
				: String(part).replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
		);
		const groups = typeof template == 'string' ? new RegExp('^' + sources.join('') + '$').exec(template)?.groups : undefined;

		return parts.map((part, i) => {
			if (!isSchemaPart(part)) return String(part);
			return groups?.[`part${i}`] ?? (part._zod.def.type == 'literal' ? String([...(part._zod.values ?? [])][0]) : '');
		});
	}

	function setTemplatePart(
		parts: readonly unknown[],
		index: number,
		event: Event & { currentTarget: HTMLInputElement | HTMLSelectElement }
	) {
		const values = splitTemplate(parts, value);
		values[index] = event.currentTarget.value;
		value = values.join('');
		onchange(event);
	}

	function partText(part: z.core.$ZodType, literal: string): string {
		const prefix = locales.zod.get(part)?.prefix;
		return prefix ? text(`${prefix}.${literal}`, { $default: literal }) : literal;
	}

	/** Localize text for a given field in the current schema. */
	function subText(name: string, replacements?: ReplacementOptions & Record<string, any>): string | undefined {
		if (!localeInfo?.prefix) return replacements?.$default;
		return text(`${localeInfo.prefix}.${name}`, replacements);
	}

	const labelText = $derived(localeInfo?.key ? text(localeInfo.key) : label || path);
	const placeholder = $derived(noLabel == 'placeholder' ? labelText : localeInfo?.placeholder ? text(localeInfo.placeholder) : undefined);

	/** Array element types that indicate the array should put elements on their own lines */
	const largeArrayTypes = ['object', 'array', 'record', 'tuple', 'template_literal'];
</script>

{#snippet labelFor(target: string)}
	{#if !noLabel}
		<label for={target}>
			{labelText}{#if localeInfo?.experimental}<Icon
					i="regular/flask"
					class="ZodInput-experimental"
					title={text('ZodInput.experimental')}
				/>{/if}
		</label>
	{/if}
{/snippet}

{#snippet _in(rest: HTMLInputAttributes)}
	<div class={['ZodInput', noLabel && 'no-label']}>
		{@render labelFor(id)}
		{#if error}<span class="ZodInput-error">{error}</span>{/if}
		<input
			{id}
			{...rest}
			bind:value
			{onchange}
			{oninput}
			required={!optional}
			{defaultValue}
			{placeholder}
			{readonly}
			class={[error && 'error']}
		/>
	</div>
{/snippet}

{#if localeInfo?.feature && !feature(localeInfo.feature)}
	<meta data-feature={localeInfo.feature} />
{:else if zIsTemporal(schema)}
	<div class={['ZodInput', noLabel && 'no-label']}>
		{@render labelFor(id)}
		{#if error}<span class="ZodInput-error">{error}</span>{/if}
		<TemporalInput
			{id}
			{schema}
			{value}
			required={!optional}
			{readonly}
			invalid={!!error}
			onchange={(next, event) => {
				value = next;
				onchange(event);
			}}
		/>
	</div>
{:else if schema.type == 'string' && localeInfo?.secret}
	<div class={['ZodInput', noLabel && 'no-label']}>
		{@render labelFor(id)}
		<Secret
			info={secrets?.()?.[path] ?? { id: path, source: null, store: 'file', editable: true }}
			label={labelText}
			save={readonly ? undefined : saveSecret}
			minLength={schema.minLength}
			maxLength={schema.maxLength}
		/>
	</div>
{:else if schema.type == 'string' && localeInfo?.multiline}
	<div class={['ZodInput', 'multiline', noLabel && 'no-label']}>
		{@render labelFor(id)}
		{#if error}<span class="ZodInput-error">{error}</span>{/if}
		<textarea
			{id}
			bind:value
			{onchange}
			{oninput}
			required={!optional}
			minlength={schema.minLength}
			maxlength={schema.maxLength}
			{placeholder}
			{readonly}
			class={[error && 'error']}></textarea>
	</div>
{:else if schema.type == 'string'}
	{@render _in({ type: schema.format == 'email' ? 'email' : 'text', ...pick(schema, 'minLength', 'maxLength') })}
{:else if schema.type == 'number'}
	{@render _in({ type: 'number', min: schema.minValue, max: schema.maxValue, step: schema.format?.includes('int') ? 1 : 0.1 })}
{:else if schema.type == 'bigint'}
	{@render _in({ type: 'number', min: Number(schema.minValue), max: Number(schema.maxValue), step: 1 })}
{:else if schema.type == 'boolean'}
	<span class={['ZodInput', noLabel && 'no-label']}>
		{@render labelFor(`${id}:checkbox`)}
		<input bind:checked={value} id="{id}:checkbox" type="checkbox" {onchange} required={!optional} {placeholder} />
		<label for="{id}:checkbox" {id} class="checkbox">
			{#if value}<Icon i="check" --size="1.3em" />{/if}
		</label>
	</span>
{:else if schema.type == 'date'}
	{@render _in({ type: 'date', min: dateAttr(schema.minDate), max: dateAttr(schema.maxDate) })}
{:else if schema.type == 'file'}
	<!-- todo -->
{:else if schema.type == 'literal'}
	<div class="ZodInput">
		{@render labelFor(id)}
		<select bind:value {id} {onchange} required={!optional}>
			{#each schema.values as literal}
				<option value={literal} selected={value === literal}>{subText(String(literal), { $default: String(literal) })}</option>
			{/each}
		</select>
	</div>
{:else if schema.type == 'template_literal'}
	{const parts = splitTemplate(schema.def.parts, value)}
	<div class={['ZodInput', noLabel && 'no-label']}>
		{@render labelFor(id)}
		{#if error}<span class="ZodInput-error">{error}</span>{/if}
		<div class={['ZodInput-template', error && 'error']}>
			{#each schema.def.parts as part, i}
				{#if !isSchemaPart(part)}
					<span>{part}</span>
				{:else if part._zod.def.type == 'literal' && part._zod.values?.size == 1}
					<span>{partText(part, parts[i])}</span>
				{:else if part._zod.def.type == 'literal'}
					<select
						id={i ? undefined : id}
						value={parts[i]}
						onchange={e => setTemplatePart(schema.def.parts, i, e)}
						disabled={readonly}
						required={!optional}
					>
						{#each part._zod.values ?? [] as literal}
							<option value={literal}>{partText(part, String(literal))}</option>
						{/each}
					</select>
				{:else}
					<input
						type="text"
						id={i ? undefined : id}
						value={parts[i]}
						onchange={e => setTemplatePart(schema.def.parts, i, e)}
						oninput={e => setTemplatePart(schema.def.parts, i, e)}
						{readonly}
						required={!optional}
					/>
				{/if}
			{/each}
		</div>
	</div>
{:else if schema.type == 'readonly'}
	<ZodInput bind:rootValue {...props} {localeInfo} label={labelText} schema={schema.def.innerType} readonly />
{:else if schema.type == 'default'}
	<ZodInput
		bind:rootValue
		{...props}
		{localeInfo}
		label={labelText}
		schema={schema.def.innerType}
		defaultValue={schema.def.defaultValue}
	/>
{:else if schema.type == 'nullable' || schema.type == 'optional'}
	<!-- defaults are handled differently -->
	<ZodInput
		bind:rootValue
		{...props}
		{localeInfo}
		label={labelText}
		schema={schema.def.innerType}
		optional={true}
		empty={schema.type == 'nullable' ? null : undefined}
	/>
{:else if schema.type == 'nonoptional'}
	<ZodInput bind:rootValue {...props} {localeInfo} label={labelText} schema={schema.def.innerType} optional={false} />
{:else if schema.type == 'array'}
	<div class={['ZodInput', noLabel && 'no-label']}>
		{@render labelFor(id)}
		<div class={['ZodInput-array', largeArrayTypes.includes(schema.element.type) && 'large']}>
			{#each value, i}
				<div class="ZodInput-element">
					<ZodInput bind:rootValue {updateValue} {idPrefix} path="{path}.{i}" schema={schema.element} noLabel={noLabel || true} />
					<button
						type="button"
						onclick={e => {
							value.splice(i, 1);
							onchange(e);
						}}
					>
						<Icon i="trash" --size="16px" />
					</button>
				</div>
			{/each}
			<button type="button" class="icon-text" onclick={() => value.push('')}>
				<Icon i="plus" --size="16px" />
				{#if noLabel == 'placeholder'}
					<span>{labelText}</span>
				{/if}
			</button>
		</div>
	</div>
{:else if (schema.type == 'record' || schema.type == 'object') && !noLabel}
	<ZodForm bind:rootValue {updateValue} {idPrefix} {path} {schema} {localeInfo} label={labelText} />
{:else if schema.type == 'record'}
	<div class="ZodInput-record">
		{#each Object.keys(value) as key}
			<ZodInput bind:rootValue {updateValue} {idPrefix} {noLabel} path="{path}.{key}" schema={schema.valueType} />
		{/each}
	</div>
{:else if schema.type == 'object'}
	{#each Object.entries(schema.shape) as [key, value]}
		<ZodInput bind:rootValue {updateValue} {idPrefix} {noLabel} path="{path}.{key}" schema={value} label={subText(key)} />
	{/each}
{:else if schema.type == 'tuple'}
	<div class="ZodInput-tuple" data-rest={schema.def.rest}>
		{#each schema.def.items as item, i}
			<ZodInput bind:rootValue {updateValue} {idPrefix} defaultValue={defaultValue?.[i]} path="{path}.{i}" schema={item} />
		{/each}
	</div>
{:else if schema.type == 'enum'}
	<div class={['ZodInput', noLabel && 'no-label']}>
		{@render labelFor(id)}
		{#if error}<span class="ZodInput-error">{error}</span>{/if}
		<select {id} {onchange} bind:value required={!optional}>
			{#each Object.entries(schema.enum) as [name, enumValue]}
				<option value={enumValue} selected={value === enumValue}>{subText(name, { $default: name })}</option>
			{/each}
		</select>
	</div>
{:else if schema.type == 'success'}
	<ZodInput bind:rootValue {...props} {localeInfo} label={labelText} schema={schema.def.innerType} {_parseSchema} />
{:else if schema.type == 'pipe'}
	<ZodInput bind:rootValue {...props} {localeInfo} label={labelText} schema={schema.def.in} {_parseSchema} />
{:else if schema.type == 'union'}
	<ZodInput bind:rootValue {...props} {localeInfo} label={labelText} schema={schema.def.options[0]} {_parseSchema} />
{:else if schema.type == 'intersection'}
	<ZodInput bind:rootValue {...props} {localeInfo} label={labelText} schema={schema.def.left} {_parseSchema} />
{:else}
	<!-- No idea how to render this -->
	<i class="error">{text('ZodInput.invalid_type', { type: JSON.stringify((schema as ZodPref)?.def?.type) })}</i>
{/if}

<style>
	:global(.ZodInput-experimental) {
		margin-left: 0.4em;
		vertical-align: -0.1em;
	}

	.ZodInput-error {
		position: fixed;
		position-anchor: --zod-input;
		bottom: calc(anchor(top) - 0.3em);
		left: anchor(left);
		color: var(--fg-error);
	}

	.ZodInput {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 1em;
		anchor-scope: --zod-input;

		input,
		textarea,
		:global(.TemporalInput) {
			anchor-name: --zod-input;
		}
	}

	.ZodInput.multiline {
		grid-template-columns: minmax(0, 1fr);
		gap: 0.5em;

		textarea {
			field-sizing: content;
			resize: none;
			min-height: 4lh;
			max-height: 20lh;
		}
	}

	.ZodInput.no-label {
		grid-template-columns: minmax(0, 1fr);
	}

	.ZodInput-template {
		display: flex;
		align-items: center;
		border-radius: 0.5em;
		padding: 0.15em;
		border: var(--border-accent);
		background-color: var(--bg-normal);
		anchor-name: --zod-input;

		&.error {
			border-color: var(--fg-error);
		}

		> :where(select, input, span) {
			border: none;
			border-radius: 0;
			anchor-name: none;

			&:not(:last-child) {
				border-right: var(--border-elevated);
			}
		}

		> input {
			flex: 1;
			min-width: 0;
		}
	}

	.ZodInput-element {
		display: flex;
		gap: 0.5em;
		align-items: center;

		& > button {
			display: contents;
		}

		& > .ZodInput {
			gap: 0.25em;
			display: flex;
			flex-direction: column;
			flex: 1;
			min-width: 0;
		}
	}

	.ZodInput-array {
		display: flex;
		gap: 0.5em;
		align-items: center;

		&.large {
			flex-direction: column;
			align-items: stretch;

			> button {
				align-self: flex-start;
			}
		}
	}

	.ZodInput-record,
	.ZodInput-tuple {
		display: flex;
		flex-direction: column;
		align-items: stretch;
		gap: 0.25em;
	}

	:global(.ZodForm) > .ZodInput,
	:global(.ZodForm-requires) > .ZodInput {
		grid-column: 1 / -1;
		grid-template-columns: subgrid;
		column-gap: normal;
		align-items: center;

		&.multiline > :not(.ZodInput-error) {
			grid-column: 1 / -1;
		}

		> label.checkbox {
			justify-self: start;
		}

		@media (width < 700px) {
			&:not(:has(> label.checkbox)) {
				grid-template-columns: minmax(0, 1fr);
				row-gap: 0.25em;
			}
		}
	}
</style>
