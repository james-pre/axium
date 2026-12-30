<script lang="ts">
	import type { IconName } from '@axium/client/icons';
	import type { SyncStore } from '@axium/client/sync';
	import { format } from '@axium/contacts/client';
	import { Init, type Address, type Contact, type Custom, type Email, type Phone, type SigDate } from '@axium/contacts/common';
	import { countries } from '@axium/core';
	import Field from '@axium/mobile/components/Field';
	import Icon from '@axium/mobile/components/Icon';
	import IconButton from '@axium/mobile/components/IconButton';
	import Overlay from '@axium/mobile/components/Overlay';
	import Select from '@axium/mobile/components/Select';
	import type { Photo } from '@axium/mobile/pictures';
	import { attempt, confirmAction, focusField } from '@axium/mobile/ui';
	import { countryName, text, zod } from '@james-pre/locales';
	import { type Snippet } from 'svelte';
	import ContactPicker from './ContactPicker.svelte';
	import DateFields from './DateFields.svelte';
	import LabelSelect from './LabelSelect.svelte';
	import { deviceCountry, formatPhone, parsePhone } from './phoneNumbers';
	import { saveContact } from '@axium/contacts/client/sync';
	import { savePicture, store } from './store.svelte';

	const {
		contact,
		initial = contact ?? {},
		photo,
		sync,
		userId,
		onclose,
		onsave,
		...rest
	}: {
		/** The contact to edit, or `null` for a new one */
		contact: Contact | null;
		/** What to start with instead of the saved contact, or for a new one */
		initial?: Partial<Init>;
		/** The picture for a contact that doesn't have one */
		photo?: Photo | null;
		sync: SyncStore;
		userId: string;
		onclose(): void;
		onsave(saved: Contact): void;
		[key: string]: unknown;
	} = $props();

	const textKeys = [
		'display',
		'prefix',
		'givenName',
		'givenName2',
		'surname',
		'suffix',
		'nickname',
		'company',
		'jobTitle',
		'department',
		'notes',
	] as const;
	type TextKey = (typeof textKeys)[number];

	const texts = $state(Object.fromEntries(textKeys.map(key => [key, initial[key] ?? ''])) as Record<TextKey, string>);
	const birthday = $state({ day: initial.birthDay, month: initial.birthMonth, year: initial.birthYear });

	/** Phone numbers as they are written, along with the saved ones they came from */
	const phones = $state(
		(initial.phones ?? []).map(phone => ({ written: formatPhone(phone), saved: phone as Phone | null, label: phone.label }))
	);
	const emails = $state<Partial<Email>[]>((initial.emails ?? []).map(email => ({ ...email })));
	const addresses = $state<Partial<Address>[]>((initial.addresses ?? []).map(address => ({ ...address })));
	const relationships = $state((initial.relationships ?? []).map(relationship => ({ ...relationship })));
	const dates = $state<Partial<SigDate>[]>((initial.dates ?? []).map(date => ({ ...date })));
	const urls = $state((initial.urls ?? []).map(url => ({ url })));
	const custom = $state<Partial<Custom>[]>((initial.custom ?? []).map(field => ({ ...field })));

	if (!contact && !phones.length) phones.push({ written: '', saved: null, label: null });

	let moreNames = $state(false),
		moreJob = $state(false),
		detailed = $state(!!(relationships.length || dates.length || urls.length || custom.length)),
		saving = $state(false),
		/** Whether a contact is being picked for a new relationship */
		picking = $state(false),
		error = $state<string | null>(null);

	const written = () => JSON.stringify([texts, birthday, phones, emails, addresses, relationships, dates, urls, custom]);
	const untouched = written();

	const countryOptions = countries
		.map(country => ({ value: country, label: countryName(country) ?? country }))
		.sort((first, second) => first.label.localeCompare(second.label));

	function labelOf(key: keyof typeof Init.shape): string {
		return text(zod.get(Init.shape[key])!.key!);
	}

	function initOf(): Init {
		const addressKeys = ['street1', 'street2', 'locality', 'subdivision', 'postalCode'] as const;

		return {
			...initial,
			...(Object.fromEntries(textKeys.map(key => [key, texts[key].trim() || null])) as Record<TextKey, string | null>),
			birthDay: birthday.day,
			birthMonth: birthday.month,
			birthYear: birthday.year ?? null,
			phones: phones
				.filter(phone => phone.written.trim())
				.map(({ written, saved, label }) => ({
					...(saved && formatPhone(saved) == written ? saved : { isDefault: !!saved?.isDefault, ...parsePhone(written) }),
					label,
				})),
			emails: emails.filter(({ email }) => email?.trim()).map(email => ({ ...email, email: email.email!.trim() })) as Email[],
			addresses: addresses
				.filter(address => addressKeys.some(key => address[key]?.trim()))
				.map(address => ({
					...address,
					...Object.fromEntries(addressKeys.map(key => [key, address[key]?.trim() || null])),
				})) as Address[],
			relationships: $state.snapshot(relationships),
			dates: dates.filter(({ day, month, year }) => day || month || year) as SigDate[],
			urls: urls
				.map(({ url }) => url.trim())
				.filter(Boolean)
				.map(url => (/^[a-z][a-z\d+.-]*:/i.test(url) ? url : 'https://' + url)),
			custom: custom
				.filter(({ value }) => value?.trim())
				.map(({ label, value }) => ({ label: label?.trim() || null, value: value!.trim() })),
			linkedUserId: contact?.linkedUserId,
		};
	}

	/** Describes a problem with the name of the field it is in */
	function describe({ path, message }: { path: PropertyKey[]; message: string }): string {
		const [key] = path as [keyof typeof Init.shape];
		const names: Partial<Record<typeof key, string>> = {
			emails: text('contact.email'),
			phones: text('contacts.list.phone'),
			addresses: text('contacts.mobile.address'),
			dates: text('contacts.mobile.date'),
			birthDay: text('contacts.mobile.birthday'),
			birthMonth: text('contacts.mobile.birthday'),
			birthYear: text('contacts.mobile.birthday'),
			urls: text('contacts.mobile.website'),
			custom: text('contacts.mobile.custom_field'),
			relationships: text('contacts.mobile.relationship'),
		};
		return `${names[key] ?? labelOf(key)}: ${message}`;
	}

	async function save(): Promise<void> {
		if (saving) return;
		saving = true;
		error = null;
		try {
			const init = initOf();
			if (!format.name(init) && !init.phones.length && !init.emails.length) throw text('contacts.mobile.nothing_entered');
			const result = Init.safeParse(init);
			if (!result.success) throw result.error.issues.map(describe).join('\n');
			const saved = await saveContact(sync, userId, { ...result.data, id: contact?.id } as Init & { id?: string });
			if (photo && !saved.hasPicture) await savePicture(sync, saved.id, photo);
			onsave(saved);
		} catch (thrown) {
			error = thrown instanceof Error ? thrown.message : String(thrown);
		} finally {
			saving = false;
		}
	}

	async function close(): Promise<void> {
		if (written() != untouched && !(await confirmAction(text('mobile.discard_edits'), text('mobile.discard')))) return;
		onclose();
	}

	function nameOf(id: string): string {
		const related = store.contacts.find(other => other.id == id);
		return (related && format.name(related)) || text('contacts.mobile.unnamed');
	}
</script>

{#snippet field(key: TextKey, focused = false)}
	<Field
		marginRight={40}
		bind:value={texts[key]}
		label={labelOf(key)}
		autocapitalizationType="words"
		onloaded={focused ? focusField : undefined}
	/>
{/snippet}

{#snippet section(icon: IconName, content: Snippet, toggle?: { open: boolean; action(): void })}
	<gridLayout rows="auto" columns="40, *" class="section">
		<Icon col="0" i={icon} size={18} horizontalAlignment="left" verticalAlignment="top" marginTop={16} />
		<stackLayout col="1">{@render content()}</stackLayout>
		{#if toggle}
			<IconButton
				col="1"
				horizontalAlignment="right"
				icon={toggle.open ? 'chevron-up' : 'chevron-down'}
				label={text(toggle.open ? 'contacts.init.show_less' : 'contacts.init.show_more')}
				size={16}
				verticalAlignment="top"
				marginTop={4}
				ontap={toggle.action}
			/>
		{/if}
	</gridLayout>
{/snippet}

{#snippet entry(content: Snippet, remove: () => void)}
	<gridLayout rows="auto" columns="*, 40" class="entry">
		<stackLayout col="0">{@render content()}</stackLayout>
		<IconButton
			col="1"
			icon="xmark"
			label={text('contacts.mobile.remove')}
			size={16}
			verticalAlignment="top"
			marginTop={4}
			ontap={remove}
		/>
	</gridLayout>
{/snippet}

{#snippet add(label: string, action: () => unknown)}
	<gridLayout rows="auto" columns="auto, *" class="add" ontap={() => attempt(action)}>
		<Icon col="0" i="plus" size={14} class="accent" verticalAlignment="middle" />
		<label col="1" text={label} verticalAlignment="middle" />
	</gridLayout>
{/snippet}

<Overlay title={contact ? text('contacts.edit') : text('contacts.new_button')} icon="xmark" onclose={close} {...rest}>
	{#snippet actions()}
		<button class="save" text={text('contacts.init.save')} isEnabled={!saving} opacity={saving ? 0.5 : 1} ontap={save} />
	{/snippet}

	<gridLayout rows="auto, *">
		{#if error}
			<label row="0" class="error problem" text={error} textWrap />
		{/if}
		<scrollView row="1">
			<stackLayout class="ContactEditor">
				{#snippet names()}
					{#if moreNames || texts.display}{@render field('display')}{/if}
					{#if moreNames || texts.prefix}{@render field('prefix')}{/if}
					{@render field('givenName', !contact)}
					{#if moreNames || texts.givenName2}{@render field('givenName2')}{/if}
					{@render field('surname')}
					{#if moreNames || texts.suffix}{@render field('suffix')}{/if}
					{#if moreNames || texts.nickname}{@render field('nickname')}{/if}
				{/snippet}
				{@render section('user', names, { open: moreNames, action: () => (moreNames = !moreNames) })}

				{#snippet job()}
					{@render field('company')}
					{@render field('jobTitle')}
					{#if moreJob || texts.department}{@render field('department')}{/if}
				{/snippet}
				{@render section('regular/buildings', job, { open: moreJob, action: () => (moreJob = !moreJob) })}

				{#snippet phoneFields()}
					{#each phones as phone, i (phone)}
						{#snippet content()}
							<Field keyboardType="phone" bind:value={phone.written} label={text('contacts.list.phone')} />
							<LabelSelect bind:value={phone.label} suggestions={['mobile', 'home', 'work', 'main']} />
						{/snippet}
						{@render entry(content, () => phones.splice(i, 1))}
					{/each}
					{@render add(text('contacts.init.add.phones'), () => phones.push({ written: '', saved: null, label: null }))}
				{/snippet}
				{@render section('phone', phoneFields)}

				{#snippet emailFields()}
					{#each emails as email, i (email)}
						{#snippet content()}
							<Field keyboardType="email" bind:value={email.email} label={text('contact.email')} />
							<LabelSelect bind:value={email.label} suggestions={['home', 'work', 'mobile']} />
						{/snippet}
						{@render entry(content, () => emails.splice(i, 1))}
					{/each}
					{@render add(text('contacts.init.add.emails'), () => emails.push({}))}
				{/snippet}
				{@render section('regular/envelope', emailFields)}

				{#snippet addressFields()}
					{#each addresses as address, i (address)}
						{#snippet content()}
							<Select
								title={text('location.country')}
								options={countryOptions}
								value={address.country}
								onchange={country => (address.country = country)}
								marginBottom={8}
							/>
							{#each ['street1', 'street2', 'locality'] as const as key}
								<Field autocapitalizationType="words" bind:value={address[key]} label={text(`location.${key}`)} />
							{/each}
							<gridLayout rows="auto" columns="*, *">
								<Field
									col="0"
									autocapitalizationType="words"
									bind:value={address.subdivision}
									label={text('location.subdivision')}
								/>
								<Field
									col="1"
									marginLeft={8}
									autocapitalizationType="allcharacters"
									bind:value={address.postalCode}
									label={text('location.postal_code')}
								/>
							</gridLayout>
							<LabelSelect bind:value={address.label} suggestions={['home', 'work']} />
						{/snippet}
						{@render entry(content, () => addresses.splice(i, 1))}
					{/each}
					{@render add(text('contacts.init.add.addresses'), () =>
						addresses.push({ country: deviceCountry() as Address['country'] })
					)}
				{/snippet}
				{@render section('regular/location-dot', addressFields)}

				{#snippet birthdayFields()}
					<label class="subtle field-label" text={text('contacts.mobile.birthday')} />
					<DateFields marginRight={40} bind:day={birthday.day} bind:month={birthday.month} bind:year={birthday.year} />
				{/snippet}
				{@render section('cake-candles', birthdayFields)}

				{#if detailed}
					{#snippet relationshipFields()}
						{#each relationships as relationship, i (relationship)}
							{#snippet content()}
								<label class="related" text={nameOf(relationship.to)} />
								<LabelSelect
									bind:value={relationship.label as string}
									suggestions={['spouse', 'child', 'parent', 'friend']}
									required
								/>
							{/snippet}
							{@render entry(content, () => relationships.splice(i, 1))}
						{/each}
						{@render add(text('contacts.init.add.relationships'), () => (picking = true))}
					{/snippet}
					{@render section('regular/circle-nodes', relationshipFields)}

					{#snippet dateFields()}
						{#each dates as date, i (date)}
							{#snippet content()}
								<DateFields bind:day={date.day} bind:month={date.month} bind:year={date.year} />
								<LabelSelect bind:value={date.label} suggestions={['anniversary']} />
							{/snippet}
							{@render entry(content, () => dates.splice(i, 1))}
						{/each}
						{@render add(text('contacts.init.add.dates'), () => dates.push({}))}
					{/snippet}
					{@render section('regular/calendar-day', dateFields)}

					{#snippet urlFields()}
						{#each urls as item, i (item)}
							{#snippet content()}
								<Field keyboardType="url" bind:value={item.url} label={text('contacts.mobile.website')} />
							{/snippet}
							{@render entry(content, () => urls.splice(i, 1))}
						{/each}
						{@render add(text('contacts.init.add.urls'), () => urls.push({ url: '' }))}
					{/snippet}
					{@render section('link-simple', urlFields)}

					{#snippet customFields()}
						{#each custom as item, i (item)}
							{#snippet content()}
								<Field bind:value={item.label} label={text('contact.label')} />
								<Field bind:value={item.value} label={text('contact.custom.value')} />
							{/snippet}
							{@render entry(content, () => custom.splice(i, 1))}
						{/each}
						{@render add(text('contacts.init.add.custom'), () => custom.push({}))}
					{/snippet}
					{@render section('regular/input-text', customFields)}
				{/if}

				{#snippet notes()}
					<textView class="field spaced" bind:text={texts.notes} hint={labelOf('notes')} />
				{/snippet}
				{@render section('regular/note', notes)}

				<button
					class="secondary"
					horizontalAlignment="center"
					text={text(detailed ? 'contacts.init.show_less' : 'contacts.init.show_more')}
					ontap={() => (detailed = !detailed)}
				/>
			</stackLayout>
		</scrollView>
	</gridLayout>
</Overlay>

{#if picking}
	<ContactPicker
		exclude={[contact?.id, ...relationships.map(({ to }) => to)]}
		onpick={picked => {
			relationships.push({ to: picked.id, label: text('contacts.mobile.labels.friend') });
			picking = false;
		}}
		onclose={() => (picking = false)}
	/>
{/if}

<style>
	.ContactEditor {
		padding: 8 8 48 20;
	}

	.problem {
		padding: 8 20;
	}

	.section {
		margin-bottom: 16;
	}

	.field {
		margin-bottom: 8;
	}

	/* Leaves room for the buttons at the end of other rows */
	.spaced {
		margin-right: 40;
	}

	.field-label {
		margin-bottom: 6;
	}

	.entry {
		margin-bottom: 8;
	}

	.related {
		padding: 12 4 0 4;
		color: var(--fg-strong);
	}

	.add {
		padding: 12 4;
		color: var(--fg-accent);
	}

	.add > Label {
		margin-left: 10;
	}

	.save {
		padding: 8 16;
		margin: 0 8;
	}
</style>
