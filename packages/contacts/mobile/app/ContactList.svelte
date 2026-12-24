<!--
	@component
	Contacts grouped by their first letter, with a search field above them.
-->

<script lang="ts">
	import { format } from '@axium/contacts/client';
	import type { Contact } from '@axium/contacts/common';
	import SearchField from '@axium/mobile/components/SearchField';
	import { text } from '@james-pre/locales';
	import { Template } from '@nativescript-community/svelte-native/components';
	import type { EventData, ListView } from '@nativescript/core';
	import ContactPicture from './ContactPicture.svelte';
	import { formatPhone } from './phoneNumbers';

	const {
		contacts,
		refreshing = false,
		onrefresh,
		onopen,
		onmenu,
		...rest
	}: {
		contacts: Contact[];
		refreshing?: boolean;
		onrefresh?(): void;
		onopen(contact: Contact): void;
		/** Runs when a contact is held */
		onmenu?(contact: Contact): void;
		[key: string]: unknown;
	} = $props();

	type Entry = { letter: string } | { contact: Contact };

	let search = $state('');

	const found = $derived.by(() => {
		const query = search.trim().toLowerCase();
		if (!query) return contacts;
		const digits = /^[\d\s()+.-]+$/.test(query) ? query.replaceAll(/\D/g, '') : '';

		return contacts.filter(
			contact =>
				[
					format.name(contact),
					contact.nickname,
					contact.company,
					contact.jobTitle,
					...contact.emails.map(({ email }) => email),
				].some(value => value?.toLowerCase().includes(query)) ||
				(digits && contact.phones.some(phone => `${phone.country ?? ''}${phone.number}`.includes(digits)))
		);
	});

	/** The heading a name goes under, ignoring accents like the sorting does */
	function letterOf(name: string): string {
		const [first] = java.text.Normalizer.normalize(name.slice(0, 1).toUpperCase(), java.text.Normalizer.Form.NFD);
		return first && first != first.toLowerCase() ? first : '#';
	}

	const entries = $derived.by(() => {
		const entries: Entry[] = [];
		let last: string | undefined;
		for (const contact of found) {
			const letter = letterOf(format.name(contact));
			if (letter != last) entries.push({ letter });
			last = letter;
			entries.push({ contact });
		}
		return entries;
	});

	/** The second line of a contact's row */
	function details(contact: Contact): string {
		const phone = contact.phones.find(phone => phone.isDefault) ?? contact.phones[0];
		const job = format.job(contact);
		return (job != format.name(contact) && job) || (phone && formatPhone(phone)) || contact.emails[0]?.email || '';
	}

	function setup(event: EventData): void {
		const listView = event.object as ListView;
		const view = listView.android as android.widget.ListView;
		view.setFastScrollEnabled(true);
		if (!onmenu) return;
		view.setOnItemLongClickListener(
			new android.widget.AdapterView.OnItemLongClickListener({
				onItemLongClick(_parent, _view, position) {
					const entry = entries[position];
					if (!entry || !('contact' in entry)) return false;
					onmenu(entry.contact);
					return true;
				},
			})
		);
	}

	function open(index: number): void {
		const entry = entries[index];
		if ('contact' in entry) onopen(entry.contact);
	}
</script>

{#snippet list()}
	<listView
		items={entries}
		itemTemplateSelector={(entry: Entry) => ('letter' in entry ? 'letter' : 'contact')}
		onitemTap={event => open(event.index)}
		onloaded={setup}
		separatorColor="transparent"
	>
		<Template key="letter">
			{#snippet children({ item })}
				<label class="heading letter" text={(item as { letter: string }).letter} />
			{/snippet}
		</Template>
		<Template key="contact">
			{#snippet children({ item })}
				{const contact = $derived((item as { contact: Contact }).contact)}
				{const second = $derived(details(contact))}
				<gridLayout rows="auto" columns="auto, *" class="ContactRow">
					<ContactPicture col="0" {contact} size={42} verticalAlignment="middle" marginRight={16} />
					<stackLayout col="1" verticalAlignment="middle">
						<label class="contact-name" text={format.name(contact) || text('contacts.mobile.unnamed')} />
						<label class="subtle" text={second} visibility={second ? 'visible' : 'collapse'} />
					</stackLayout>
				</gridLayout>
			{/snippet}
		</Template>
	</listView>
{/snippet}

<gridLayout rows="auto, *" class="ContactList" {...rest}>
	<SearchField row="0" bind:value={search} hint={text('contacts.mobile.search')} margin="8 16" />

	{#if onrefresh}
		<pullToRefresh row="1" {refreshing} {onrefresh}>{@render list()}</pullToRefresh>
	{:else}
		<gridLayout row="1">{@render list()}</gridLayout>
	{/if}

	{#if !found.length}
		<label
			row="1"
			class="subtle list-message"
			text={contacts.length ? text('contacts.mobile.no_results') : text('contacts.list.empty')}
			textWrap
			verticalAlignment="top"
		/>
	{/if}
</gridLayout>

<style>
	.letter {
		margin: 12 20 4 20;
	}

	.ContactRow {
		padding: 8 20;
	}

	.contact-name {
		color: var(--fg-strong);
	}
</style>
