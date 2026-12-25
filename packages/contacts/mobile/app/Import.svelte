<script lang="ts">
	import { NetworkError } from '@axium/client/requests';
	import type { SyncStore } from '@axium/client/sync';
	import Icon from '@axium/mobile/components/Icon';
	import Overlay from '@axium/mobile/components/Overlay';
	import Picture from '@axium/mobile/components/Picture';
	import ProgressBar from '@axium/mobile/components/ProgressBar';
	import type { PickedFile } from '@axium/mobile/files';
	import circleCheck from '@axium/mobile/icons/circle-check';
	import circle from '@axium/mobile/icons/regular/circle';
	import { attempt, errorMessage, toast } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { Template } from '@nativescript-community/svelte-native/components';
	import { onDestroy } from 'svelte';
	import { deviceSync } from './deviceSync.svelte';
	import { fileContacts, importContact, phoneContacts, type ImportableContact } from './import';
	import { store } from './store.svelte';

	const {
		sync,
		userId,
		files,
		onclose,
		...rest
	}: {
		sync: SyncStore;
		userId: string;
		/** vCard files to import, instead of the contacts on the phone */
		files?: PickedFile[];
		onclose(): void;
		[key: string]: unknown;
	} = $props();

	let contacts = $state.raw<ImportableContact[] | null>(null),
		selected = $state.raw(new Set<string>()),
		error = $state<string | null>(null),
		/** How many contacts have been handled, while importing */
		progress = $state<number | null>(null),
		/** Why contacts couldn't be imported, by ID */
		failures = $state.raw(new Map<string, string>()),
		closed = false;

	const entries = $derived(
		contacts?.map(contact => ({ contact, isSelected: selected.has(contact.id), failure: failures.get(contact.id) })) ?? []
	);

	async function load(): Promise<void> {
		if (files) contacts = await fileContacts(files, store.contacts);
		else {
			await deviceSync.allow();
			contacts = phoneContacts(store.contacts);
		}
		selected = new Set(contacts.filter(contact => !contact.isKnown).map(contact => contact.id));
	}

	load().catch(thrown => (error = errorMessage(thrown)));
	onDestroy(() => (closed = true));

	function toggle(id: string): void {
		if (progress !== null) return;
		selected = selected.symmetricDifference(new Set([id]));
	}

	async function importSelected(): Promise<void> {
		const wanted = contacts!.filter(contact => selected.has(contact.id));
		let imported = 0;
		failures = new Map();
		progress = 0;

		for (const contact of wanted) {
			if (closed) return;
			try {
				await importContact(sync, userId, contact);
				imported++;
				selected = selected.difference(new Set([contact.id]));
				contacts = contacts!.map(other => (other.id == contact.id ? { ...other, isKnown: true } : other));
			} catch (thrown) {
				if (thrown instanceof NetworkError) {
					toast(errorMessage(thrown));
					break;
				}
				failures = new Map(failures).set(contact.id, errorMessage(thrown));
			}
			progress++;
		}

		progress = null;
		if (imported) toast(text('contacts.mobile.imported', { count: imported }));
		if (imported == wanted.length) onclose();
	}
</script>

<Overlay title={text(files ? 'contacts.mobile.import_file' : 'contacts.mobile.import')} {onclose} {...rest}>
	{#snippet actions()}
		{#if contacts?.length && progress === null}
			<button
				class="import"
				text={text('contacts.mobile.import_count', { count: selected.size })}
				isEnabled={!!selected.size}
				opacity={selected.size ? 1 : 0.5}
				ontap={() => attempt(importSelected)}
			/>
		{/if}
	{/snippet}

	{#if error}
		<label class="error list-message" text={error} textWrap verticalAlignment="top" />
	{:else if !contacts}
		<activityIndicator busy verticalAlignment="top" marginTop={32} />
	{:else if !contacts.length}
		<label
			class="subtle list-message"
			text={text(files ? 'contacts.mobile.import_file_empty' : 'contacts.mobile.import_empty')}
			textWrap
			verticalAlignment="top"
		/>
	{:else}
		<gridLayout rows="auto, *">
			<stackLayout row="0" class="status">
				{#if progress !== null}
					<ProgressBar value={progress / (progress + selected.size || 1)} />
				{/if}
			</stackLayout>
			<listView row="1" items={entries} onitemTap={event => toggle(entries[event.index].contact.id)} separatorColor="transparent">
				<Template>
					{#snippet children({ item })}
						{const { contact, isSelected, failure } = $derived(item as (typeof entries)[number])}
						<gridLayout rows="auto" columns="auto, *, auto" class="row">
							<Picture col="0" route={null} name={contact.name} size={42} marginRight={16} />
							<stackLayout col="1" verticalAlignment="middle">
								<label text={contact.name || text('contacts.mobile.unnamed')} />
								<label
									class={failure ? 'error failure' : 'subtle'}
									text={failure ?? text('contacts.mobile.already_known')}
									visibility={failure || contact.isKnown ? 'visible' : 'collapse'}
									textWrap
								/>
							</stackLayout>
							<Icon
								col="2"
								icon={isSelected ? circleCheck : circle}
								size={22}
								class={isSelected ? 'accent' : 'subtle'}
								verticalAlignment="middle"
							/>
						</gridLayout>
					{/snippet}
				</Template>
			</listView>
		</gridLayout>
	{/if}
</Overlay>

<style>
	.import {
		padding: 8 16;
		margin: 0 8;
	}

	.failure {
		font-size: 14;
	}

	.status {
		padding: 0 20;
	}

	.row {
		padding: 8 20;
	}
</style>
