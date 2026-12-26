<script lang="ts">
	import { newMessage } from '@axium/email/client';
	import type { AccountInfo } from '@axium/mobile/account';
	import { Loader } from '@axium/mobile/loader.svelte';
	import { requestNotificationPermission } from '@axium/mobile/notifications';
	import { syncWhileOpen } from '@axium/mobile/sync';
	import { attempt } from '@axium/mobile/ui';
	import { Utils } from '@nativescript/core';
	import { onDestroy } from 'svelte';
	import AccountEditor from './AccountEditor.svelte';
	import Attachment from './Attachment.svelte';
	import Composer from './Composer.svelte';
	import FilterEditor from './FilterEditor.svelte';
	import MessageList from './MessageList.svelte';
	import { closeScreen, navigation, openScreen } from './screens.svelte';
	import Settings from './Settings.svelte';
	import Signature from './Signature.svelte';
	import { loadAccount, openMailbox, store, sync } from './store.svelte';
	import Thread from './Thread.svelte';

	const { account }: { account: AccountInfo } = $props();

	onDestroy(openMailbox(account));

	/** Brings the messages up to date, keeping the saved ones when that fails, such as offline. */
	const loader = new Loader(() => Promise.all([sync.pull(), loadAccount()]));

	/** Opens what another app asked to write, once the user's address and signature are known. */
	$effect(() => {
		const { requested } = navigation;
		if (!requested || (loader.loading && !store.mailbox.ready)) return;
		const { fields, files } = $state.snapshot(requested) as typeof requested;
		navigation.requested = null;
		const message = newMessage(store.user, store.settings.signature, navigation.account);
		const content = [...(fields.content?.content ?? []), ...message.content.content];
		openScreen({
			kind: 'composer',
			id: crypto.randomUUID(),
			composition: { ...message, ...fields, content: { type: 'doc', content } },
			isNew: true,
			files,
		});
	});

	onDestroy(syncWhileOpen(sync));
	void loader.run();

	const activity = Utils.android.getCurrentActivity();
	if (activity) void attempt(() => requestNotificationPermission(activity));
</script>

<gridLayout class="Email">
	<MessageList {account} {loader} visibility={navigation.screens.length ? 'hidden' : 'visible'} />

	{#each navigation.screens as screen (screen)}
		{const visibility = $derived(screen == navigation.screens.at(-1) ? 'visible' : 'hidden')}
		{#if screen.kind == 'thread'}
			<Thread {visibility} id={screen.id} {loader} onclose={closeScreen} />
		{:else if screen.kind == 'composer'}
			<Composer
				{visibility}
				id={screen.id}
				initial={screen.composition}
				isNew={screen.isNew}
				files={screen.files}
				onclose={closeScreen}
			/>
		{:else if screen.kind == 'attachment'}
			<Attachment {visibility} attachment={screen.attachment} onclose={closeScreen} />
		{:else if screen.kind == 'settings'}
			<Settings {visibility} onclose={closeScreen} />
		{:else if screen.kind == 'signature'}
			<Signature {visibility} onclose={closeScreen} />
		{:else if screen.kind == 'account'}
			<AccountEditor {visibility} id={screen.id} onclose={closeScreen} />
		{:else}
			<FilterEditor {visibility} id={screen.id} onclose={closeScreen} />
		{/if}
	{/each}
</gridLayout>
