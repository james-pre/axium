<script lang="ts">
	import { zIsTemporal, type ZodPref } from '@axium/core';
	import { isZodByteSize } from '@james-pre/byte-size/zod';
	import feature from '@axium/core/features';
	import * as forms from '@axium/client/forms';
	import { formContext, isSchemaPart, partText, splitTemplate, type Field, type FormContext } from '@axium/client/forms';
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
	import { getContext, setContext } from 'svelte';
	import { getByString, setByString } from 'utilium';
	import ByteSizeInput from './ByteSizeInput.svelte';
	import Icon from './Icon.svelte';
	import Select from './Select.svelte';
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
	}

	let { rootValue = $bindable(), updateValue, ...props }: Props = $props();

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
				update() {
					revision++;
					return updateValue(rootValue);
				},
			})
		: getContext<FormContext>(formContext);

	let value = $state<any>(getByString(form.rootValue, path));

	const textOf = (current: unknown): string => (current === undefined || current === null ? '' : String(current));

	let draft = $state(textOf(value));

	let lastRoot = form.rootValue;
	$effect(() => {
		if (form.rootValue === lastRoot) return;
		lastRoot = form.rootValue;
		value = getByString(form.rootValue, path);
		draft = textOf(value);
	});

	let error = $state<string | null>(null);

	const field: Field = { schema, path, optional, empty, defaultValue };

	function onchange(): void {
		const result = forms.updateField(form.rootValue, field, value);
		error = result.error;
		if (result.changed) form.update();
	}

	function set(next: unknown): void {
		value = next;
		onchange();
	}

	function changeText(text: string): void {
		draft = text;
		if (text === textOf(value)) return;
		if (text === '') return set('');
		if (schema.type == 'number') return set(Number(text));
		if (schema.type != 'bigint') return set(text);
		try {
			set(BigInt(text));
		} catch (thrown) {
			error = errorMessage(thrown);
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
		await forms.saveSecret(form, field, result.text);
		secretSaved = true;
	}

	let secretSaved = $state(false);
	const secretInfo = $derived(form.secrets?.[path] ?? { id: path, source: null, store: 'file' as const, editable: true });
	const secretSource = $derived(secretSaved ? secretInfo.store : secretInfo.source);

	function setTemplatePart(parts: readonly unknown[], index: number, part: string): void {
		set(forms.replaceTemplatePart(parts, value, index, part));
	}

	/** Localize text for a given field in the current schema. */
	const subText = (name: string, replacements?: ReplacementOptions & Record<string, any>) =>
		forms.fieldText(localeInfo, name, replacements);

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
		setByString(form.rootValue, path, value);
	}

	function removeElement(index: number): void {
		value.splice(index, 1);
		onchange();
	}

	const labelText = $derived(forms.fieldLabel(localeInfo, label, path));
	const placeholder = $derived(forms.fieldPlaceholder(localeInfo, labelText, noLabel));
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
			<label col="0" class="subtle" text={labelText} textWrap />
			{#if localeInfo?.experimental}
				<Icon col="1" icon={flask} size={12} marginLeft={6} verticalAlignment="middle" />
			{/if}
		</gridLayout>
	{/if}
{/snippet}

{#snippet fieldError()}
	{#if error}
		<label class="error ZodInput-error" text={error} textWrap />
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
{:else if isZodByteSize(schema)}
	<stackLayout class="ZodInput">
		{@render fieldLabel()}
		<ByteSizeInput {value} {readonly} title={labelText} hint={placeholder} onchange={set} />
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
				verticalAlignment="middle"
			/>
			<label row="0" col="1" class="secret-id" text={secretInfo.id} verticalAlignment="middle" />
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
			<label row="1" colSpan="4" class="subtle" text={text(`Secret.${secretSource ?? 'unset'}`, { id: secretInfo.id })} textWrap />
		</gridLayout>
	</stackLayout>
{:else if schema.type == 'string' && localeInfo?.multiline}
	<stackLayout class="ZodInput">
		{@render fieldLabel()}
		<textView
			text={draft}
			hint={placeholder ?? ''}
			editable={!readonly}
			maxLength={schema.maxLength ?? undefined}
			ontextChange={event => changeText(event.value)}
			class={error ? 'invalid' : ''}
		/>
		{@render fieldError()}
	</stackLayout>
{:else if schema.type == 'string' || schema.type == 'number' || schema.type == 'bigint'}
	<stackLayout class="ZodInput">
		{@render fieldLabel()}
		<textField
			text={draft}
			hint={placeholder ?? (defaultValue !== undefined ? String(defaultValue) : '')}
			keyboardType={keyboard}
			autocapitalizationType={keyboard ? 'none' : undefined}
			editable={!readonly}
			maxLength={schema.type == 'string' ? (schema.maxLength ?? undefined) : undefined}
			returnKeyType="done"
			ontextChange={event => changeText(event.value)}
			class={error ? 'invalid' : ''}
		/>
		{@render fieldError()}
	</stackLayout>
{:else if schema.type == 'boolean'}
	<gridLayout rows="auto" columns="*, auto, auto" class="ZodInput">
		<label col="0" text={labelText} textWrap verticalAlignment="middle" />
		{#if localeInfo?.experimental}
			<Icon col="1" icon={flask} size={12} marginLeft={6} verticalAlignment="middle" />
		{/if}
		<switch col="2" checked={!!value} isEnabled={!readonly} oncheckedChange={event => event.value != !!value && set(event.value)} />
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
			<Icon col="0" icon={calendar} size={16} marginRight={12} verticalAlignment="middle" />
			<label
				col="1"
				text={value instanceof Date ? value.toLocaleDateString() : (placeholder ?? '')}
				class={value instanceof Date ? '' : 'subtle'}
				verticalAlignment="middle"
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
					<label text={String(part)} verticalAlignment="middle" marginRight={4} />
				{:else if part._zod.def.type == 'literal' && part._zod.values?.size == 1}
					<label text={partText(part, parts[i])} verticalAlignment="middle" marginRight={4} />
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
						ontextChange={event => setTemplatePart(schema.def.parts, i, event.value)}
						marginRight={4}
					/>
				{/if}
			{/each}
		</wrapLayout>
		{@render fieldError()}
	</stackLayout>
{:else if schema.type == 'readonly'}
	<ZodInput {...props} {localeInfo} label={labelText} schema={schema.def.innerType} readonly />
{:else if schema.type == 'default' || schema.type == 'prefault'}
	<ZodInput {...props} {localeInfo} label={labelText} schema={schema.def.innerType} defaultValue={schema.parse(undefined)} />
{:else if schema.type == 'nullable' || schema.type == 'optional'}
	<ZodInput
		{...props}
		{localeInfo}
		label={labelText}
		schema={schema.def.innerType}
		optional
		empty={schema.type == 'nullable' ? null : undefined}
	/>
{:else if schema.type == 'nonoptional'}
	<ZodInput {...props} {localeInfo} label={labelText} schema={schema.def.innerType} optional={false} />
{:else if schema.type == 'array'}
	<stackLayout class="ZodInput">
		{@render fieldLabel()}
		<stackLayout class="ZodInput-array">
			{#each value ?? [], i}
				<gridLayout rows="auto" columns="*, auto" class="ZodInput-element">
					<stackLayout col="0">
						<ZodInput path="{path}.{i}" schema={schema.element} {readonly} noLabel={noLabel || true} />
					</stackLayout>
					{#if !readonly}
						<stackLayout col="1" class="element-action" ontap={() => removeElement(i)}>
							<Icon icon={trash} size={16} />
						</stackLayout>
					{/if}
				</gridLayout>
			{/each}
			{#if !readonly && (value ?? []).length < forms.maxElements(schema)}
				<gridLayout rows="auto" columns="auto, auto" class="element-add" ontap={addElement}>
					<Icon col="0" icon={plus} size={16} verticalAlignment="middle" />
					{#if noLabel == 'placeholder'}
						<label col="1" text={labelText} marginLeft={8} />
					{/if}
				</gridLayout>
			{/if}
		</stackLayout>
	</stackLayout>
{:else if (schema.type == 'record' || schema.type == 'object') && !noLabel}
	<ZodSection {path} {schema} {localeInfo} label={labelText} {readonly} />
{:else if schema.type == 'record'}
	<stackLayout class="ZodInput-record">
		{#each Object.keys(value ?? {}) as key}
			<ZodInput {noLabel} {readonly} path="{path}.{key}" schema={schema.valueType} />
		{/each}
	</stackLayout>
{:else if schema.type == 'object'}
	<stackLayout>
		{#each Object.entries(schema.shape) as [key, child]}
			<ZodInput {noLabel} {readonly} path="{path}.{key}" schema={child} label={subText(key)} />
		{/each}
	</stackLayout>
{:else if schema.type == 'tuple'}
	<stackLayout class="ZodInput">
		{@render fieldLabel()}
		<gridLayout rows="auto" columns={schema.def.items.map(() => '*').join(', ')} class="ZodInput-tuple">
			{#each schema.def.items as item, i}
				<stackLayout col={i} marginRight={i < schema.def.items.length - 1 ? 8 : 0}>
					<ZodInput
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
	<ZodInput {...props} {localeInfo} label={labelText} schema={schema.def.innerType} />
{:else if schema.type == 'pipe'}
	<ZodInput {...props} {localeInfo} label={labelText} schema={schema.def.in} />
{:else if schema.type == 'union'}
	<ZodInput {...props} {localeInfo} label={labelText} schema={schema.def.options[0]} />
{:else if schema.type == 'intersection'}
	<ZodInput {...props} {localeInfo} label={labelText} schema={schema.def.left} />
{:else}
	<label class="error" text={text('ZodInput.invalid_type', { type: JSON.stringify((schema as ZodPref)?.def?.type) })} textWrap />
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
		vertical-align: middle;
	}

	.element-add {
		padding: 12 4;
	}
</style>
