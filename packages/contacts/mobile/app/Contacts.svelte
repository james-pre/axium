<script lang="ts">
	import type { AccountInfo } from '@axium/mobile/account';
	import AppHeader from '@axium/mobile/components/AppHeader';
	import DeviceSyncOffer from '@axium/mobile/components/DeviceSyncOffer';
	import FloatingButton from '@axium/mobile/components/FloatingButton';
	import IconButton from '@axium/mobile/components/IconButton';
	import LoadStatus from '@axium/mobile/components/LoadStatus';
	import { Loader } from '@axium/mobile/loader.svelte';
	import { syncWhileOpen } from '@axium/mobile/sync';
	import { attempt } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { onDestroy } from 'svelte';
	import { contactMenu } from './actions';
	import ContactEditor from './ContactEditor.svelte';
	import ContactList from './ContactList.svelte';
	import ContactPicker from './ContactPicker.svelte';
	import ContactView from './ContactView.svelte';
	import { deviceSync } from './deviceSync.svelte';
	import Import from './Import.svelte';
	import { edit, screens } from './screens.svelte';
	import Settings from './Settings.svelte';
	import { openContacts, store } from './store.svelte';
	import { contactSync } from './sync';

	const { account }: { account: AccountInfo } = $props();

	const sync = contactSync(account);

	/** Brings the contacts up to date, keeping the saved ones when that fails, such as offline. */
	const loader = new Loader(async () => {
		await sync.pull();
		await deviceSync.run(sync);
	});

	function close(): void {
		screens.pop();
	}

	/** Closes a contact that was deleted, such as on another device. */
	$effect(() => {
		const top = screens.at(-1);
		if (top?.kind == 'contact' && store.ready && !store.contacts.some(contact => contact.id == top.id)) close();
	});

	onDestroy(openContacts(account));
	onDestroy(deviceSync.follow(sync));
	onDestroy(syncWhileOpen(sync));
	void loader.run();
</script>

<gridLayout class="Contacts">
	<gridLayout rows="auto, auto, *">
		<AppHeader row="0" title={text('app_name.contacts')} {account} {sync} refresh={loader.run}>
			<IconButton icon="gear" label={text('contacts.mobile.settings')} ontap={() => screens.push({ kind: 'settings' })} />
		</AppHeader>

		{#if store.ready}
			<DeviceSyncOffer
				row="1"
				{deviceSync}
				{sync}
				title={text('contacts.mobile.keep_on_phone')}
				hint={text('contacts.mobile.keep_on_phone_hint')}
			/>
		{/if}

		{#if store.ready}
			<ContactList
				row="2"
				contacts={store.contacts}
				refreshing={loader.loading}
				onrefresh={loader.run}
				onopen={contact => screens.push({ kind: 'contact', id: contact.id })}
				onmenu={contact =>
					attempt(() =>
						contactMenu(contact, { sync, reach: true, onedit: () => screens.push({ kind: 'editor', id: contact.id }) })
					)}
			/>
		{:else}
			<LoadStatus row="2" error={loader.error} onretry={loader.run} />
		{/if}

		{#if store.ready}
			<FloatingButton
				row="2"
				icon="plus"
				accessibilityLabel={text('contacts.new_button')}
				ontap={() => screens.push({ kind: 'editor', id: null })}
			/>
		{/if}
	</gridLayout>

	{#each screens as screen (screen)}
		{#if screen.kind == 'contact'}
			{const contact = $derived(store.contacts.find(contact => contact.id == screen.id))}
			{#if contact}
				<ContactView
					{contact}
					{sync}
					userId={account.userId}
					onclose={close}
					onedit={() => screens.push({ kind: 'editor', id: contact.id })}
					onopen={id => screens.push({ kind: 'contact', id })}
				/>
			{/if}
		{:else if screen.kind == 'editor'}
			<ContactEditor
				contact={store.contacts.find(contact => contact.id == screen.id) ?? null}
				initial={screen.initial}
				photo={screen.photo}
				{sync}
				userId={account.userId}
				onclose={close}
				onsave={saved => {
					close();
					if (!screen.id || screen.initial) screens.push({ kind: 'contact', id: saved.id });
				}}
			/>
		{:else if screen.kind == 'add'}
			<ContactPicker
				title={text('contacts.mobile.add_details')}
				oncreate={() => edit(null, screen.inserted)}
				onpick={contact => edit(contact, screen.inserted)}
				onclose={close}
			/>
		{:else if screen.kind == 'settings'}
			<Settings {sync} onclose={close} onimport={() => screens.push({ kind: 'import' })} />
		{:else if store.ready}
			<Import {sync} userId={account.userId} files={screen.files} onclose={close} />
		{/if}
	{/each}
</gridLayout>
