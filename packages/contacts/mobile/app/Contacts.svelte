<script lang="ts">
	import type { AccountInfo } from '@axium/mobile/account';
	import AppHeader from '@axium/mobile/components/AppHeader';
	import DeviceSyncOffer from '@axium/mobile/components/DeviceSyncOffer';
	import FloatingButton from '@axium/mobile/components/FloatingButton';
	import IconButton from '@axium/mobile/components/IconButton';
	import gear from '@axium/mobile/icons/gear';
	import plus from '@axium/mobile/icons/plus';
	import { syncWhileOpen } from '@axium/mobile/sync';
	import { attempt, errorMessage, onBack } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { onDestroy } from 'svelte';
	import { contactMenu } from './actions';
	import ContactEditor from './ContactEditor.svelte';
	import ContactList from './ContactList.svelte';
	import ContactView from './ContactView.svelte';
	import { deviceSync } from './deviceSync.svelte';
	import Import from './Import.svelte';
	import { screens } from './screens.svelte';
	import Settings from './Settings.svelte';
	import { openContacts, store } from './store.svelte';
	import { contactSync } from './sync';

	const { account }: { account: AccountInfo } = $props();

	const sync = contactSync(account);

	let loading = $state(false),
		error = $state<string | null>(null);

	/** Brings the contacts up to date, keeping the saved ones when that fails, such as offline. */
	async function load(): Promise<void> {
		loading = true;
		error = null;
		try {
			await sync.pull();
			await deviceSync.run(sync);
		} catch (thrown) {
			error = errorMessage(thrown);
		} finally {
			loading = false;
		}
	}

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
	onDestroy(
		onBack(() => {
			// the editor handles this itself, asking about unsaved changes
			if (!screens.length || screens.at(-1)?.kind == 'editor') return false;
			close();
			return true;
		})
	);
	void load();
</script>

<gridLayout class="Contacts">
	<gridLayout rows="auto, auto, *">
		<AppHeader row="0" title={text('app_name.contacts')} {account} {sync} refresh={load}>
			<IconButton icon={gear} label={text('contacts.mobile.settings')} ontap={() => screens.push({ kind: 'settings' })} />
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
				refreshing={loading}
				onrefresh={load}
				onopen={contact => screens.push({ kind: 'contact', id: contact.id })}
				onmenu={contact =>
					attempt(() =>
						contactMenu(contact, { sync, reach: true, onedit: () => screens.push({ kind: 'editor', id: contact.id }) })
					)}
			/>
		{:else if error}
			<label row="2" class="error list-message" text={error} textWrap verticalAlignment="top" />
		{:else}
			<activityIndicator row="2" busy verticalAlignment="top" marginTop={32} />
		{/if}

		{#if store.ready}
			<FloatingButton
				row="2"
				icon={plus}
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
				{sync}
				userId={account.userId}
				onclose={close}
				onsave={saved => {
					close();
					if (!screen.id) screens.push({ kind: 'contact', id: saved.id });
				}}
			/>
		{:else if screen.kind == 'settings'}
			<Settings {sync} onclose={close} onimport={() => screens.push({ kind: 'import' })} />
		{:else}
			<Import {sync} userId={account.userId} onclose={close} />
		{/if}
	{/each}
</gridLayout>
