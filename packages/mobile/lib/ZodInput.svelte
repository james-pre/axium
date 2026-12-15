<script lang="ts">
	import { zIsTemporal, type ZodPref } from '@axium/core';
	import feature from '@axium/core/features';
	import { isSchemaPart, secretsContext, splitTemplate, type SecretsGetter } from '@axium/mobile/forms';
	import fileLock from '@axium/mobile/icons/file-lock';
	import lockKeyhole from '@axium/mobile/icons/lock-keyhole';
	import plus from '@axium/mobile/icons/plus';
	import calendar from '@axium/mobile/icons/regular/calendar';
	import flask from '@axium/mobile/icons/regular/flask';
	import trash from '@axium/mobile/icons/trash';
	import xmark from '@axium/mobile/icons/xmark';
	import { attempt, errorMessage, pickDate, toast } from '@axium/mobile/ui';
	import * as locales from '@james-pre/locales';
	import { text, type ReplacementOptions } from '@james-pre/locales';
	import { Dialogs, Utils } from '@nativescript/core';
	import { getContext } from 'svelte';
	import { getByString, setByString } from 'utilium';
	import { prettifyError, type z } from 'zod';
	import Icon from './Icon.svelte';
	import Select from './Select.svelte';
	import TemporalInput from './TemporalInput.svelte';
	import ZodForm from './ZodForm.svelte';
	import ZodInput from './ZodInput.svelte';

	interface Props {
		localeInfo?: locales.ZodInfo;
		rootValue: any;
		path: string;
		label?: string;
		schema: ZodPref;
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
		optional,
		empty,
		readonly,
		defaultValue,
		updateValue,
		noLabel,
		localeInfo = locales.zod.get(schema),
	} = props;

	const secrets = getContext<SecretsGetter | undefined>(secretsContext);

	let value = $state<any>(getByString(rootValue, path));

	let lastRoot = rootValue;
	$effect(() => {
		if (rootValue === lastRoot) return;
		lastRoot = rootValue;
		value = getByString(rootValue, path);
	});

	let error = $state<string | null>(null);

	/** Text being edited in a text field, committed when the field loses focus */
	let draft = $state('');
	$effect(() => {
		draft = value === undefined || value === null ? '' : String(value);
	});

	/** Temporal values are compared as strings, since comparing them with `==` throws */
	function equal(a: unknown, b: unknown): boolean {
		if (!zIsTemporal(schema)) return a == b;
		return a !== null && a !== undefined && b !== null && b !== undefined && String(a) == String(b);
	}

	function removeValue(): void {
		const parts = path.split('.');
		const key = parts.pop()!;
		const parent = parts.length ? getByString<any, string>(rootValue, parts.join('.')) : rootValue;
		delete parent?.[key];
	}

	function onchange(): void {
		if (optional && (value === '' || value === null || value === undefined)) {
			error = null;
			if (getByString(rootValue, path) === empty) return;
			if (empty === null) setByString(rootValue, path, null);
			else removeValue();
			updateValue(rootValue);
			return;
		}

		let parsed;
		try {
			parsed = schema.parse(value);
			error = null;
		} catch (thrown: any) {
			error = prettifyError(thrown);
			return;
		}

		const oldValue = getByString(rootValue, path);
		if (equal(parsed, oldValue)) return;

		if (equal(defaultValue, parsed)) removeValue();
		else setByString(rootValue, path, parsed);

		updateValue(rootValue);
	}

	function set(next: unknown): void {
		value = next;
		onchange();
	}

	function commitDraft(): void {
		if (draft === '') return set('');
		if (schema.type == 'number') return set(Number(draft));
		if (schema.type != 'bigint') return set(draft);
		try {
			set(BigInt(draft));
		} catch (thrown) {
			error = errorMessage(thrown);
		}
	}

	/** Sends a new secret, then drops it from `rootValue` so later updates don't send it again */
	async function saveSecret(secret: string): Promise<void> {
		const result = schema.safeParse(secret);
		if (!result.success) throw prettifyError(result.error);

		setByString(rootValue, path, result.data);
		try {
			await updateValue(rootValue);
		} finally {
			removeValue();
		}
	}

	async function editSecret(): Promise<void> {
		const result = await Dialogs.prompt({
			title: labelText,
			message: secretSource ? text('Secret.replace_notice') : undefined,
			inputType: 'password',
			okButtonText: text('Secret.save'),
			cancelButtonText: text('generic.cancel'),
		});
		if (!result.result || !result.text) return;
		await saveSecret(result.text);
		secretSaved = true;
	}

	let secretSaved = $state(false);
	const secretInfo = $derived(secrets?.()?.[path] ?? { id: path, source: null, store: 'file' as const, editable: true });
	const secretSource = $derived(secretSaved ? secretInfo.store : secretInfo.source);

	function setTemplatePart(parts: readonly unknown[], index: number, part: string): void {
		const values = splitTemplate(parts, value);
		values[index] = part;
		set(values.join(''));
	}

	function partText(part: z.core.$ZodType, literal: string): string {
		const prefix = locales.zod.get(part)?.prefix;
		return prefix ? text(`${prefix}.${literal}`, { $default: literal }) : literal;
	}

	/** Localize text for a given field in the current schema. */
	function subText(name: string, replacements?: ReplacementOptions & Record<string, any>): string {
		if (!localeInfo?.prefix) return replacements?.$default ?? name;
		return text(`${localeInfo.prefix}.${name}`, replacements);
	}

	async function chooseDate(): Promise<void> {
		const current = value instanceof Date ? value : null;
		const zone = Temporal.Now.timeZoneId();
		const toPlain = (date: Date) => date.toTemporalInstant().toZonedDateTimeISO(zone).toPlainDate();
		const picked = await pickDate(current ? toPlain(current) : undefined, {
			minimum: schema.type == 'date' && schema.minDate ? toPlain(schema.minDate) : null,
			maximum: schema.type == 'date' && schema.maxDate ? toPlain(schema.maxDate) : null,
		});
		if (picked) set(new Date(picked.toZonedDateTime({ timeZone: zone }).epochMilliseconds));
	}

	function addElement(): void {
		if (schema.type != 'array') return;
		value ??= [];
		const initial = schema.element.safeParse(undefined);
		value.push(initial.success ? initial.data : '');
		setByString(rootValue, path, value);
	}

	function removeElement(index: number): void {
		value.splice(index, 1);
		onchange();
	}

	const labelText = $derived(localeInfo?.key ? text(localeInfo.key) : label || path);
	const placeholder = $derived(noLabel == 'placeholder' ? labelText : localeInfo?.placeholder ? text(localeInfo.placeholder) : undefined);
	const keyboard = $derived(
		schema.type == 'number' || schema.type == 'bigint'
			? schema.type == 'bigint' || schema.format?.includes('int')
				? 'integer'
				: 'number'
			: schema.type == 'string' && schema.format == 'email'
				? 'email'
				: schema.type == 'string' && schema.format == 'url'
					? 'url'
					: undefined
	);
</script>

{#snippet fieldLabel()}
	{#if !noLabel}
		<gridLayout rows="auto" columns="auto, auto" class="ZodInput-label">
			<label col="0" class="subtle" text={labelText} textWrap={true} />
			{#if localeInfo?.experimental}
				<Icon col="1" icon={flask} size={12} marginLeft={6} verticalAlignment="center" />
			{/if}
		</gridLayout>
	{/if}
{/snippet}

{#snippet fieldError()}
	{#if error}
		<label class="error ZodInput-error" text={error} textWrap={true} />
	{/if}
{/snippet}

{#if localeInfo?.feature && !feature(localeInfo.feature)}
	<!-- hidden by a feature flag -->
{:else if zIsTemporal(schema)}
	<stackLayout class="ZodInput">
		{@render fieldLabel()}
		<TemporalInput
			{schema}
			{value}
			{readonly}
			{optional}
			hint={placeholder ?? labelText}
			onchange={next => {
				value = next;
				onchange();
			}}
		/>
		{@render fieldError()}
	</stackLayout>
{:else if schema.type == 'string' && localeInfo?.secret}
	<stackLayout class="ZodInput">
		{@render fieldLabel()}
		<gridLayout rows="auto, auto" columns="auto, *, auto, auto" class="Secret">
			<Icon
				row="0"
				col="0"
				icon={(secretSource ?? secretInfo.store) == 'systemd' ? lockKeyhole : fileLock}
				size={16}
				verticalAlignment="center"
			/>
			<label row="0" col="1" class="secret-id" text={secretInfo.id} verticalAlignment="center" />
			<button
				row="0"
				col="2"
				class="secondary small"
				text={text('mobile.forms.copy')}
				ontap={() => {
					Utils.copyToClipboard(secretInfo.id);
					toast(text('mobile.copied'));
				}}
			/>
			{#if !readonly && secretInfo.editable}
				<button
					row="0"
					col="3"
					class="small"
					text={text(secretSource ? 'Secret.replace' : 'Secret.add')}
					ontap={() => attempt(editSecret)}
				/>
			{/if}
			<label
				row="1"
				colSpan="4"
				class="subtle"
				text={text(`Secret.${secretSource ?? 'unset'}`, { id: secretInfo.id })}
				textWrap={true}
			/>
		</gridLayout>
	</stackLayout>
{:else if schema.type == 'string' && localeInfo?.multiline}
	<stackLayout class="ZodInput">
		{@render fieldLabel()}
		<textView
			bind:text={draft}
			hint={placeholder ?? ''}
			editable={!readonly}
			maxLength={schema.maxLength ?? undefined}
			onblur={commitDraft}
			class={error ? 'invalid' : ''}
		/>
		{@render fieldError()}
	</stackLayout>
{:else if schema.type == 'string' || schema.type == 'number' || schema.type == 'bigint'}
	<stackLayout class="ZodInput">
		{@render fieldLabel()}
		<textField
			bind:text={draft}
			hint={placeholder ?? (defaultValue !== undefined ? String(defaultValue) : '')}
			keyboardType={keyboard}
			autocapitalizationType={keyboard ? 'none' : undefined}
			editable={!readonly}
			maxLength={schema.type == 'string' ? (schema.maxLength ?? undefined) : undefined}
			returnKeyType="done"
			onblur={commitDraft}
			onreturnPress={commitDraft}
			class={error ? 'invalid' : ''}
		/>
		{@render fieldError()}
	</stackLayout>
{:else if schema.type == 'boolean'}
	<gridLayout rows="auto" columns="*, auto" class="ZodInput">
		<gridLayout rows="auto" columns="auto, auto" col="0" verticalAlignment="center">
			<label col="0" text={labelText} textWrap={true} />
			{#if localeInfo?.experimental}
				<Icon col="1" icon={flask} size={12} marginLeft={6} verticalAlignment="center" />
			{/if}
		</gridLayout>
		<switch col="1" checked={!!value} isEnabled={!readonly} oncheckedChange={event => event.value != !!value && set(event.value)} />
	</gridLayout>
{:else if schema.type == 'date'}
	<stackLayout class="ZodInput">
		{@render fieldLabel()}
		<gridLayout
			rows="auto"
			columns="auto, *, auto"
			class="Select"
			opacity={readonly ? 0.5 : 1}
			ontap={() => !readonly && attempt(chooseDate)}
		>
			<Icon col="0" icon={calendar} size={16} marginRight={12} verticalAlignment="center" />
			<label
				col="1"
				text={value instanceof Date ? value.toLocaleDateString() : (placeholder ?? '')}
				class={value instanceof Date ? '' : 'subtle'}
				verticalAlignment="center"
			/>
			{#if value instanceof Date && optional && !readonly}
				<stackLayout col="2" ontap={() => set(undefined)} paddingLeft={12}>
					<Icon icon={xmark} size={14} />
				</stackLayout>
			{/if}
		</gridLayout>
		{@render fieldError()}
	</stackLayout>
{:else if schema.type == 'file'}
	<!-- not supported on the web either -->
{:else if schema.type == 'literal'}
	<stackLayout class="ZodInput">
		{@render fieldLabel()}
		<Select
			title={labelText}
			options={[
				...(optional ? [{ value: undefined, label: text('generic.none') }] : []),
				...schema.values
					.values()
					.map(literal => ({ value: literal, label: subText(String(literal), { $default: String(literal) }) })),
			]}
			{value}
			isEnabled={!readonly}
			onchange={set}
		/>
	</stackLayout>
{:else if schema.type == 'enum'}
	<stackLayout class="ZodInput">
		{@render fieldLabel()}
		<Select
			title={labelText}
			options={[
				...(optional ? [{ value: undefined, label: text('generic.none') }] : []),
				...Object.entries(schema.enum).map(([name, enumValue]) => ({ value: enumValue, label: subText(name, { $default: name }) })),
			]}
			{value}
			isEnabled={!readonly}
			onchange={set}
		/>
		{@render fieldError()}
	</stackLayout>
{:else if schema.type == 'template_literal'}
	{const parts = splitTemplate(schema.def.parts, value)}
	<stackLayout class="ZodInput">
		{@render fieldLabel()}
		<wrapLayout class="ZodInput-template">
			{#each schema.def.parts as part, i}
				{#if !isSchemaPart(part)}
					<label text={String(part)} verticalAlignment="center" marginRight={4} />
				{:else if part._zod.def.type == 'literal' && part._zod.values?.size == 1}
					<label text={partText(part, parts[i])} verticalAlignment="center" marginRight={4} />
				{:else if part._zod.def.type == 'literal'}
					<Select
						title={labelText}
						options={[...(part._zod.values ?? [])].map(literal => ({
							value: String(literal),
							label: partText(part, String(literal)),
						}))}
						value={parts[i]}
						isEnabled={!readonly}
						onchange={(next: string) => setTemplatePart(schema.def.parts, i, next)}
						compact
						marginRight={4}
					/>
				{:else}
					<textField
						text={parts[i]}
						editable={!readonly}
						minWidth={80}
						onblur={event => setTemplatePart(schema.def.parts, i, event.object.text)}
						onreturnPress={event => setTemplatePart(schema.def.parts, i, event.object.text)}
						marginRight={4}
					/>
				{/if}
			{/each}
		</wrapLayout>
		{@render fieldError()}
	</stackLayout>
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
	<stackLayout class="ZodInput">
		{@render fieldLabel()}
		<stackLayout class="ZodInput-array">
			{#each value ?? [], i}
				<gridLayout rows="auto" columns="*, auto" class="ZodInput-element">
					<stackLayout col="0">
						<ZodInput
							bind:rootValue
							{updateValue}
							path="{path}.{i}"
							schema={schema.element}
							{readonly}
							noLabel={noLabel || true}
						/>
					</stackLayout>
					{#if !readonly}
						<stackLayout col="1" class="element-action" ontap={() => removeElement(i)}>
							<Icon icon={trash} size={16} />
						</stackLayout>
					{/if}
				</gridLayout>
			{/each}
			{#if !readonly}
				<gridLayout rows="auto" columns="auto, auto" class="element-add" ontap={addElement}>
					<Icon col="0" icon={plus} size={16} verticalAlignment="center" />
					{#if noLabel == 'placeholder'}
						<label col="1" text={labelText} marginLeft={8} />
					{/if}
				</gridLayout>
			{/if}
		</stackLayout>
	</stackLayout>
{:else if (schema.type == 'record' || schema.type == 'object') && !noLabel}
	<ZodForm bind:rootValue {updateValue} {path} {schema} {localeInfo} label={labelText} {readonly} />
{:else if schema.type == 'record'}
	<stackLayout class="ZodInput-record">
		{#each Object.keys(value ?? {}) as key}
			<ZodInput bind:rootValue {updateValue} {noLabel} {readonly} path="{path}.{key}" schema={schema.valueType} />
		{/each}
	</stackLayout>
{:else if schema.type == 'object'}
	<stackLayout>
		{#each Object.entries(schema.shape) as [key, child]}
			<ZodInput bind:rootValue {updateValue} {noLabel} {readonly} path="{path}.{key}" schema={child} label={subText(key)} />
		{/each}
	</stackLayout>
{:else if schema.type == 'tuple'}
	<stackLayout class="ZodInput">
		{@render fieldLabel()}
		<gridLayout rows="auto" columns={schema.def.items.map(() => '*').join(', ')} class="ZodInput-tuple">
			{#each schema.def.items as item, i}
				<stackLayout col={i} marginRight={i < schema.def.items.length - 1 ? 8 : 0}>
					<ZodInput
						bind:rootValue
						{updateValue}
						{readonly}
						defaultValue={defaultValue?.[i]}
						path="{path}.{i}"
						schema={item}
						label="{labelText} {i + 1}"
						noLabel="placeholder"
					/>
				</stackLayout>
			{/each}
		</gridLayout>
	</stackLayout>
{:else if schema.type == 'success'}
	<ZodInput bind:rootValue {...props} {localeInfo} label={labelText} schema={schema.def.innerType} />
{:else if schema.type == 'pipe'}
	<ZodInput bind:rootValue {...props} {localeInfo} label={labelText} schema={schema.def.in} />
{:else if schema.type == 'union'}
	<ZodInput bind:rootValue {...props} {localeInfo} label={labelText} schema={schema.def.options[0]} />
{:else if schema.type == 'intersection'}
	<ZodInput bind:rootValue {...props} {localeInfo} label={labelText} schema={schema.def.left} />
{:else}
	<label class="error" text={text('ZodInput.invalid_type', { type: JSON.stringify((schema as ZodPref)?.def?.type) })} textWrap={true} />
{/if}

<style>
	.ZodInput {
		padding: 8 0;
	}

	.ZodInput-label {
		margin-bottom: 4;
	}

	.ZodInput-error {
		font-size: 14;
		margin-top: 4;
	}

	.secret-id {
		font-family: monospace;
		margin: 0 8;
	}

	.small {
		padding: 6 10;
		margin-left: 6;
		font-size: 14;
	}

	.element-action {
		padding: 12;
		vertical-alignment: center;
	}

	.element-add {
		padding: 12 4;
	}
</style>
