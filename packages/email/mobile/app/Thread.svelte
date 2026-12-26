<script lang="ts">
	import {
		findAccount,
		forward,
		fromDraft,
		inMailbox,
		mailboxOf,
		moveActions,
		replyTo,
		shownAccount,
		threadOf,
		withOlder,
	} from '@axium/email/client';
	import type { Email } from '@axium/email/common';
	import Icon from '@axium/mobile/components/Icon';
	import IconButton from '@axium/mobile/components/IconButton';
	import LoadStatus from '@axium/mobile/components/LoadStatus';
	import Overlay from '@axium/mobile/components/Overlay';
	import boxArchive from '@axium/mobile/icons/box-archive';
	import ellipsis from '@axium/mobile/icons/ellipsis-vertical';
	import pen from '@axium/mobile/icons/pen';
	import trash from '@axium/mobile/icons/trash';
	import type { Loader } from '@axium/mobile/loader.svelte';
	import { dismissNotification } from '@axium/mobile/notifications';
	import { attempt, showMenu, toast } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { untrack } from 'svelte';
	import { SvelteMap } from 'svelte/reactivity';
	import { messageActions, removeWithConfirmation } from './actions';
	import { loadContent } from './contents';
	import { older } from './older.svelte';
	import { openScreen } from './screens.svelte';
	import { changeMessages, findEmail, store } from './store.svelte';
	import ThreadMessage from './ThreadMessage.svelte';

	const { id, loader, onclose, ...rest }: { id: string; loader: Loader; onclose(): void; [key: string]: unknown } = $props();

	const opened = $derived(findEmail(id));
	const thread = $derived.by(() => {
		if (!opened) return [];
		const known = withOlder(store.mailbox.emails, older.emails);
		return threadOf(inMailbox(known, store.user, mailboxOf(store.user, opened)), opened);
	});

	let isLoading = $state(true);

	/** Conversations can have older messages that aren't kept on the device, or can be from before all that are. */
	$effect(() => {
		if (!store.mailbox.ready) return;
		const isKept = untrack(() => opened && !findAccount(store.user, opened.accountId)?.devicesSince);
		if (isKept) {
			isLoading = false;
			return;
		}
		older
			.loadThread(id)
			.catch(error => console.warn('Could not load older messages of a conversation:', error))
			.finally(() => (isLoading = false));
	});
	/** The messages that actions apply to, which are the ones in the same folder */
	const affected = $derived(thread.filter(email => email.folder == opened?.folder));

	/** Which messages the user opened or closed, instead of the opened, last and unread ones */
	const toggled = new SvelteMap<string, boolean>();

	$effect(() => {
		for (const [index, email] of thread.entries()) {
			if (untrack(() => toggled.has(email.id))) continue;
			toggled.set(email.id, email.id == id || index == thread.length - 1 || !email.read);
		}
	});

	const unread = $derived(thread.filter(email => !email.read && email.folder != 'drafts' && toggled.get(email.id)));

	let markedUnread = false;

	$effect(() => {
		if (markedUnread || !unread.length) return;
		const ids = unread.map(email => email.id);
		for (const readId of ids) dismissNotification('email:' + readId);
		void attempt(() => changeMessages(ids, { read: true }));
	});

	function openMenu(): Promise<void> {
		const ids = affected.map(email => email.id);
		return showMenu(
			...messageActions(affected, ids, () => {
				markedUnread = true;
				onclose();
			})
		);
	}

	async function archive(): Promise<void> {
		await changeMessages(
			affected.map(email => email.id),
			{ folder: 'archive' }
		);
		onclose();
	}

	async function remove(): Promise<void> {
		if (await removeWithConfirmation(affected)) onclose();
	}

	function reply(email: Email, all: boolean): void {
		const composition = replyTo(store.user, email, all, store.settings.signature);
		openScreen({ kind: 'composer', id: crypto.randomUUID(), composition, isNew: true });
	}

	function forwardMessage(email: Email): void {
		const composition = forward(store.user, email, store.settings.signature);
		openScreen({ kind: 'composer', id: crypto.randomUUID(), composition, isNew: true });
	}

	async function editDraft(email: Email): Promise<void> {
		const composition = fromDraft(store.user, { ...email, ...(await loadContent(email)) });
		openScreen({ kind: 'composer', id: email.id, composition, isNew: false });
	}

	/** Closes a conversation that was deleted, such as on another device. */
	let wasOpened = false;
	$effect(() => {
		if (opened) wasOpened = true;
		else if (wasOpened) onclose();
		else if (!loader.loading && !loader.error && !isLoading) {
			toast(text('email.mobile.unavailable'));
			onclose();
		}
	});
</script>

<Overlay {onclose} {...rest}>
	{#snippet actions()}
		{#if opened}
			{#if moveActions(store.user, opened).some(({ folder }) => folder == 'archive')}
				<IconButton icon={boxArchive} label={text('email.archive')} ontap={archive} />
			{/if}
			<IconButton icon={trash} label={text('generic.delete')} ontap={remove} />
			<IconButton icon={ellipsis} label={text('mobile.more')} ontap={openMenu} />
		{/if}
	{/snippet}

	{#if opened}
		<scrollView>
			<stackLayout class="thread">
				<label class="title subject" text={opened.subject || text('email.no_subject')} textWrap />
				{const account = $derived(shownAccount(store.user, opened))}
				{#if account}<label class="subtle account" text={account.name} />{/if}
				{#each thread as email (email.id)}
					{#if email.folder == 'drafts'}
						<gridLayout columns="auto, auto, *" class="draft" ontap={() => attempt(() => editDraft(email))}>
							<Icon col="0" icon={pen} size={14} verticalAlignment="middle" />
							<label col="1" class="draft-label" text={text('email.draft')} />
							<label col="2" class="subtle" text={email.snippet ?? ''} maxLines={1} verticalAlignment="middle" />
						</gridLayout>
					{:else}
						<ThreadMessage
							{email}
							expanded={!!toggled.get(email.id)}
							ontoggle={() => toggled.set(email.id, !toggled.get(email.id))}
							onreply={all => reply(email, all)}
							onforward={() => forwardMessage(email)}
						/>
					{/if}
				{/each}
			</stackLayout>
		</scrollView>
	{:else}
		<LoadStatus error={loader.error} onretry={loader.run} />
	{/if}
</Overlay>

<style>
	.thread {
		padding-bottom: 32;
	}

	.subject {
		margin: 4 20 12 20;
	}

	.account {
		margin: -8 20 12 20;
	}

	.draft {
		padding: 14 20;
		border-top-width: 1;
		border-top-color: var(--border-alt-color);
	}

	.draft-label {
		margin: 0 12;
		font-weight: bold;
	}
</style>
