<script lang="ts">
	import { text, type ReplacementOptions } from '@axium/client';
	import { zIsTemporal, type ZodPref } from '@axium/core';
	import feature from '@axium/core/features';
	import * as locales from '@james-pre/locales';
	import * as forms from '@axium/client/forms';
	import { formContext, isSchemaPart, partText, splitTemplate, type Field, type FormContext, type FormSchema } from '@axium/client/forms';
	import { getContext, setContext } from 'svelte';
	import type { Attachment } from 'svelte/attachments';
	import type { HTMLInputAttributes } from 'svelte/elements';
	import { getByString, pick, setByString } from 'utilium';
	import { isZodByteSize } from '@james-pre/byte-size/zod';
	import ByteSizeInput from './ByteSizeInput.svelte';
	import Icon from './Icon.svelte';
	import Switch from './Switch.svelte';
	import Secret from './Secret.svelte';
	import TemporalInput from './TemporalInput.svelte';
	import ZodInput from './ZodInput.svelte';
	import ZodSection from './ZodSection.svelte';

	interface Props {
		localeInfo?: locales.ZodInfo;
		path: string;
		label?: string;
		schema: ZodPref;
		defaultValue?: any;
		optional?: boolean;
		/** What an emptied optional field is set to; `undefined` removes it */
		empty?: null;
		readonly?: boolean;
		noLabel?: boolean | 'placeholder';
		/** Only for inputs that aren't in a form, with `updateValue` */
		rootValue?: any;
		/** Only for inputs that aren't in a form */
		updateValue?(value: any): unknown;
		/** Only for inputs that aren't in a form */
		idPrefix?: string;
	}

	let { rootValue = $bindable(), updateValue, idPrefix, ...props }: Props = $props();

	let { label, path, schema, optional, empty, readonly, defaultValue, noLabel, localeInfo = locales.zod.get(schema) } = props;

	let revision = $state(0);

	const form = updateValue
		? setContext<FormContext>(formContext, {
				get rootValue() {
					return rootValue;
				},
				get revision() {
					return revision;
				},
				get idPrefix() {
					return idPrefix;
				},
				update() {
					revision++;
					return updateValue(rootValue);
				},
			})
		: getContext<FormContext>(formContext);

	const id = (form.idPrefix ? form.idPrefix + ':' : '') + path.replaceAll(' ', '_');

	let value = $state<any>(getByString(form.rootValue, path));

	let lastRoot = form.rootValue;
	$effect(() => {
		if (form.rootValue === lastRoot) return;
		lastRoot = form.rootValue;
		value = getByString(form.rootValue, path);
		error = null;
	});

	let error = $state<string | null>(null);

	/** Keeps a form from being submitted while the text in it isn't the value it would submit */
	const blockInvalid: Attachment<HTMLInputElement | HTMLTextAreaElement> = element => element.setCustomValidity(error ?? '');

	/** Counts removed elements, since the ones after them have to be created again */
	let removals = $state(0);

	/** A date as `<input type="date">` expects it, in this device's time zone */
	function dateAttr(date: Date | null): string | null {
		if (!date) return null;
		return date.toTemporalInstant().toZonedDateTimeISO(Temporal.Now.timeZoneId()).toPlainDate().toString({ calendarName: 'never' });
	}

	const field: Field = { schema, path, optional, empty, defaultValue };

	function onchange(e: Event) {
		const result = forms.updateField(form.rootValue, field, value, !(e instanceof KeyboardEvent && e.key !== 'Enter'));
		error = result.error;
		if (result.changed) form.update();
	}

	async function saveSecret(secret: string) {
		await forms.saveSecret(form, field, secret);
		if (form.manual) value = secret;
	}

	const oninput = onchange;

	/** Elements are edited in the root value, so the ones in `value` can be outdated */
	const currentElements = (): unknown[] =>
		value.map((element: unknown, i: number) => getByString(form.rootValue, `${path}.${i}`) ?? element);

	function addElement(element: ZodPref) {
		const elements = [...currentElements(), forms.emptyElement(element)];
		value = elements;
		// The inputs inside an object need it to exist in the root value
		if (forms.isSection(element)) setByString(form.rootValue, path, elements);
	}

	function removeElement(index: number) {
		const elements = currentElements().toSpliced(index, 1);
		value = elements;
		removals++;
		setByString(form.rootValue, path, elements);
		if (schema.safeParse(elements).success) form.update();
	}

	function choose(option: unknown, isChosen: boolean, event: Event) {
		const others = (value ?? []).filter((other: unknown) => other !== option);
		value = isChosen ? [...others, option] : others;
		onchange(event);
	}

	function setTemplatePart(
		parts: readonly unknown[],
		index: number,
		event: Event & { currentTarget: HTMLInputElement | HTMLSelectElement }
	) {
		value = forms.replaceTemplatePart(parts, value, index, event.currentTarget.value);
		onchange(event);
	}

	/** Localize text for a given field in the current schema. */
	const subText = (name: string, replacements?: ReplacementOptions & Record<string, any>) =>
		forms.fieldText(localeInfo, name, replacements);

	const labelText = $derived(forms.fieldLabel(localeInfo, label, path));
	const placeholder = $derived(forms.fieldPlaceholder(localeInfo, labelText, noLabel));

	/** Array element types that indicate the array should put elements on their own lines */
	const largeArrayTypes = ['object', 'array', 'record', 'tuple', 'template_literal'];
</script>

{#snippet labelFor(target?: string)}
	{#if !noLabel}
		<div class="ZodInput-label">
			<svelte:element this={target ? 'label' : 'span'} for={target}>
				{labelText}{#if localeInfo?.experimental}<Icon
						i="regular/flask"
						class="ZodInput-experimental"
						title={text('ZodInput.experimental')}
					/>{/if}
			</svelte:element>
			{#if localeInfo?.help}<span id="{id}:help" class="subtle">{text(localeInfo.help)}</span>{/if}
		</div>
	{/if}
{/snippet}

{#snippet emptyOption()}
	{#if optional}
		<option value={empty} selected={value === empty}>{placeholder ?? text('generic.none')}</option>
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
			required={!optional && defaultValue !== ''}
			{defaultValue}
			{placeholder}
			{readonly}
			aria-describedby={localeInfo?.help && !noLabel ? `${id}:help` : undefined}
			class={[error && 'error']}
			{@attach blockInvalid}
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
{:else if isZodByteSize(schema)}
	<div class={['ZodInput', noLabel && 'no-label']}>
		{@render labelFor(id)}
		{#if error}<span class="ZodInput-error">{error}</span>{/if}
		<ByteSizeInput
			{id}
			{schema}
			{value}
			required={!optional}
			{readonly}
			invalid={!!error}
			{placeholder}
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
			info={form.secrets?.[path] ?? { id: path, source: null, store: 'file', editable: true }}
			label={labelText}
			save={readonly ? undefined : saveSecret}
			pending={form.manual ? !!value : undefined}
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
			class={[error && 'error']}
			{@attach blockInvalid}></textarea>
	</div>
{:else if schema.type == 'string' && localeInfo?.password}
	{@render _in({ type: 'password', autocomplete: 'new-password', ...pick(schema, 'minLength', 'maxLength') })}
{:else if schema.type == 'string'}
	{@render _in({ type: schema.format == 'email' ? 'email' : 'text', ...pick(schema, 'minLength', 'maxLength') })}
{:else if schema.type == 'number'}
	{@render _in({ type: 'number', min: schema.minValue, max: schema.maxValue, step: schema.format?.includes('int') ? 1 : 0.1 })}
{:else if schema.type == 'bigint'}
	{@render _in({ type: 'number', min: Number(schema.minValue), max: Number(schema.maxValue), step: 1 })}
{:else if schema.type == 'boolean'}
	<span class={['ZodInput', noLabel && 'no-label']}>
		{@render labelFor(`${id}:checkbox`)}
		<Switch bind:checked={value} id="{id}:checkbox" {onchange} />
	</span>
{:else if schema.type == 'date'}
	{@render _in({ type: 'date', min: dateAttr(schema.minDate), max: dateAttr(schema.maxDate) })}
{:else if schema.type == 'file'}
	<!-- todo -->
{:else if schema.type == 'literal'}
	<div class="ZodInput">
		{@render labelFor(id)}
		<select bind:value {id} {onchange} required={!optional}>
			{@render emptyOption()}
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
	<ZodInput {...props} {localeInfo} label={labelText} schema={schema.def.innerType} readonly />
{:else if schema.type == 'default' || schema.type == 'prefault'}
	<ZodInput {...props} {localeInfo} label={labelText} schema={schema.def.innerType} defaultValue={schema.parse(undefined)} />
{:else if schema.type == 'nullable' || schema.type == 'optional'}
	<!-- defaults are handled differently -->
	<ZodInput
		{...props}
		{localeInfo}
		label={labelText}
		schema={schema.def.innerType}
		optional={true}
		empty={schema.type == 'nullable' ? null : undefined}
	/>
{:else if schema.type == 'nonoptional'}
	<ZodInput {...props} {localeInfo} label={labelText} schema={schema.def.innerType} optional={false} />
{:else if schema.type == 'array' && schema.element.type == 'enum'}
	<div class={['ZodInput', noLabel && 'no-label']} role="group" aria-label={labelText}>
		{@render labelFor()}
		<div class="ZodInput-choices">
			{#each Object.entries(schema.element.enum) as [name, enumValue] (enumValue)}
				{const isChosen = $derived(!!value?.includes(enumValue))}
				<span class="ZodInput-choice">
					<Switch
						id="{id}:{enumValue}"
						checked={isChosen}
						disabled={readonly}
						onchange={event => choose(enumValue, event.currentTarget.checked, event)}
					/>
					<label for="{id}:{enumValue}">{subText(name, { $default: name })}</label>
				</span>
			{/each}
		</div>
	</div>
{:else if schema.type == 'array' && forms.isSection(schema.element) && !noLabel}
	<div class="ZodInput-list" role="group" aria-label={labelText}>
		{@render labelFor()}
		{#key removals}
			{#each value, i}
				<div class="ZodInput-card">
					<ZodSection
						path="{path}.{i}"
						schema={forms.unwrap(schema.element) as FormSchema}
						localeInfo={forms.infoOf(schema.element)}
					/>
					{#if value.length > forms.minElements(schema)}
						<button type="button" class="reset" title={text('generic.delete')} onclick={() => removeElement(i)}>
							<Icon i="trash" --size="16px" />
						</button>
					{/if}
				</div>
			{/each}
		{/key}
		{#if value.length < forms.maxElements(schema)}
			<button type="button" class="icon-text" title={text('ZodInput.add')} onclick={() => addElement(schema.element)}>
				<Icon i="plus" --size="16px" />
			</button>
		{/if}
	</div>
{:else if schema.type == 'array'}
	<div class={['ZodInput', noLabel && 'no-label']}>
		{@render labelFor(id)}
		<div class={['ZodInput-array', (largeArrayTypes.includes(schema.element.type) || zIsTemporal(schema.element)) && 'large']}>
			{#key removals}
				{#each value, i}
					<div class="ZodInput-element">
						<ZodInput path="{path}.{i}" schema={schema.element} noLabel={noLabel || true} />
						{#if value.length > forms.minElements(schema)}
							<button type="button" class="reset" onclick={() => removeElement(i)}>
								<Icon i="trash" --size="16px" />
							</button>
						{/if}
					</div>
				{/each}
			{/key}
			{#if value.length < forms.maxElements(schema)}
				<button type="button" class="icon-text" onclick={() => addElement(schema.element)}>
					<Icon i="plus" --size="16px" />
					{#if noLabel == 'placeholder'}
						<span>{labelText}</span>
					{/if}
				</button>
			{/if}
		</div>
	</div>
{:else if (schema.type == 'record' || schema.type == 'object') && !noLabel}
	<ZodSection {path} {schema} {localeInfo} label={labelText} />
{:else if schema.type == 'record'}
	<div class="ZodInput-record">
		{#each Object.keys(value) as key}
			<ZodInput {noLabel} path="{path}.{key}" schema={schema.valueType} />
		{/each}
	</div>
{:else if schema.type == 'object'}
	{#each Object.entries(schema.shape) as [key, value]}
		<ZodInput {noLabel} path="{path}.{key}" schema={value} label={subText(key)} />
	{/each}
{:else if schema.type == 'tuple'}
	<div class="ZodInput-tuple" data-rest={schema.def.rest}>
		{#each schema.def.items as item, i}
			<ZodInput defaultValue={defaultValue?.[i]} path="{path}.{i}" schema={item} />
		{/each}
	</div>
{:else if schema.type == 'enum'}
	<div class={['ZodInput', noLabel && 'no-label']}>
		{@render labelFor(id)}
		{#if error}<span class="ZodInput-error">{error}</span>{/if}
		<select {id} {onchange} bind:value required={!optional}>
			{@render emptyOption()}
			{#each Object.entries(schema.enum) as [name, enumValue]}
				<option value={enumValue} selected={value === enumValue}>{subText(name, { $default: name })}</option>
			{/each}
		</select>
	</div>
{:else if schema.type == 'success'}
	<ZodInput {...props} {localeInfo} label={labelText} schema={schema.def.innerType} />
{:else if schema.type == 'pipe'}
	<ZodInput {...props} {localeInfo} label={labelText} schema={schema.def.in} />
{:else if schema.type == 'union'}
	<ZodInput {...props} {localeInfo} label={labelText} schema={schema.def.options[0]} />
{:else if schema.type == 'intersection'}
	<ZodInput {...props} {localeInfo} label={labelText} schema={schema.def.left} />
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

	.ZodInput-label {
		display: flex;
		flex-direction: column;
		gap: 0.25em;
	}

	.ZodInput-choices {
		display: flex;
		flex-direction: column;
		gap: 0.5em;
	}

	.ZodInput-choice {
		display: flex;
		align-items: center;
		gap: 0.75em;
		overflow-wrap: anywhere;
	}

	.ZodInput {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 1em;
		anchor-scope: --zod-input;

		input,
		textarea,
		:global(.TemporalInput),
		:global(.ByteSizeInput) {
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
		flex-wrap: wrap;
		align-items: center;

		&.large {
			flex-direction: column;
			align-items: stretch;

			> button {
				align-self: flex-start;
			}
		}
	}

	.ZodInput-list {
		grid-column: 1 / -1;
		display: flex;
		flex-direction: column;
		align-items: stretch;
		gap: 0.75em;
		margin-top: 0.75em;

		> .ZodInput-label {
			font-weight: bold;

			> .subtle {
				font-weight: normal;
			}
		}

		> button {
			align-self: flex-start;
		}
	}

	.ZodInput-card {
		display: flex;
		align-items: flex-start;
		gap: 1em;
		padding: 1em;
		border: var(--border-accent);
		border-radius: 1em;
		background-color: var(--bg-menu);

		> :global(.ZodForm) {
			flex: 1;
			min-width: 0;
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
	:global(.ZodForm-field) > .ZodInput {
		grid-column: 1 / -1;
		grid-template-columns: subgrid;
		column-gap: normal;
		align-items: center;

		&.multiline > :not(.ZodInput-error) {
			grid-column: 1 / -1;
		}

		> :global(label.checkbox) {
			justify-self: start;
		}

		@media (width < 700px) {
			&:not(:has(> :global(label.checkbox))) {
				grid-template-columns: minmax(0, 1fr);
				row-gap: 0.25em;
			}
		}
	}
</style>
