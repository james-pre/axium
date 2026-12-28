<script lang="ts">
	import { goto } from '$app/navigation';
	import { text } from '@axium/client';
	import { Icon } from '@axium/client/components';
	import { confirm } from '@axium/client/dialogs';
	import { toast, toastStatus } from '@axium/client/toast';
	import {
		changeEmails,
		deleteEmails,
		isDeletedForever,
		isTrusted,
		moveActions,
		shownAccount,
		type BulkChanges,
	} from '@axium/email/client';
	import type { Email } from '@axium/email/common';
	import { LabelMenu, ThreadMessage } from '@axium/email/components';
	import { getContext, untrack } from 'svelte';
	import { emailApp, type EmailApp } from '../../context.js';
	import { isTyping } from '../../keyboard.js';
	import { deepClone } from 'utilium';

	const { data } = $props();

	const app = getContext<EmailApp>(emailApp);

	/** The opened, last and unread messages are expanded at first */
	function initiallyExpanded(): Record<string, boolean> {
		const { thread, id } = data;
		return Object.fromEntries(thread.map(email => [email.id, email.id == id || email == thread.at(-1) || !email.read]));
	}

	let thread = $state(data.thread);
	let expanded = $state(initiallyExpanded());

	$effect(() => {
		thread = data.thread;
		expanded = { ...initiallyExpanded(), ...untrack(() => expanded) };
	});

	const focused = $derived(thread.find(email => email.id == data.id) ?? thread.at(-1)!);
	const last = $derived(thread.findLast(email => email.folder != 'drafts') ?? focused);
	const account = $derived(shownAccount(app.user, focused));
	const back = $derived(app.link(data.folder));

	/** The messages that actions apply to, which are the ones in the same folder */
	const affected = $derived(thread.filter(email => email.folder == focused.folder));

	const allRead = $derived(thread.every(email => email.read));
	$effect(() => {
		if (allRead) void app.refreshCounts();
	});

	async function change(changes: BulkChanges) {
		try {
			const ids = affected.map(email => email.id);
			await changeEmails(app.user.id, ids, changes);
			if (changes.folder || changes.read === false) return await goto(back);

			for (const email of affected) {
				email.starred = changes.starred ?? email.starred;
				const kept = email.labels.filter(label => !changes.removeLabels?.includes(label));
				email.labels = [...new Set([...kept, ...(changes.addLabels ?? [])])];
			}
		} catch (error) {
			void toast('error', error);
		}
	}

	async function remove() {
		const ids = affected.map(email => email.id);

		if (isDeletedForever(focused.folder)) {
			const message = text('email.delete_confirm', { count: ids.length });
			if (!(await confirm(message, { danger: true, confirmText: text('email.delete_forever') }))) return;
		}

		await toastStatus(
			deleteEmails(app.user.id, ids).then(() => goto(back)),
			text('email.toast_deleted')
		);
	}

	async function trust(address: string) {
		try {
			await app.updateSettings({ trustedSenders: [...app.settings.trustedSenders, address] });
		} catch (error) {
			void toast('error', error);
		}
	}

	function onkeydown(event: KeyboardEvent) {
		if (isTyping(event)) return;

		const actions: Record<string, () => unknown> = {
			r: () => app.composer()?.reply(last),
			a: () => app.composer()?.reply(last, true),
			f: () => app.composer()?.forward(last),
			e: () => focused.folder == 'inbox' && change({ folder: 'archive' }),
			u: () => change({ read: false }),
			s: () => change({ starred: !focused.starred }),
			c: () => app.composer()?.compose(),
			'/': () => app.focusSearch(),
			'#': remove,
			Delete: remove,
			Escape: () => goto(back),
		};

		if (!Object.hasOwn(actions, event.key)) return;
		event.preventDefault();
		void actions[event.key]();
	}
</script>

<svelte:window {onkeydown} />

<svelte:head>
	<title>{focused.subject || text('email.no_subject')} — {text('app_name.email')}</title>
</svelte:head>

<div id="email-view-container">
	<div class="view-actions">
		<a href={back} title={text('email.back')}><Icon i="arrow-left" /></a>
		<button
			type="button"
			class="reset"
			onclick={() => change({ starred: !focused.starred })}
			title={focused.starred ? text('email.unstar') : text('email.star')}
		>
			<Icon i={focused.starred ? 'star' : 'regular/star'} --fill={focused.starred ? 'var(--fg-warning)' : undefined} />
		</button>
		{#each moveActions(app.user, focused) as { folder, icon, text } (folder)}
			<button type="button" class="reset" title={text} onclick={() => change({ folder })}><Icon i={icon} /></button>
		{/each}
		<LabelMenu labels={app.settings.labels} emails={affected} onchange={change} />
		<button type="button" class="reset" onclick={() => change({ read: false })} title={text('email.mark_unread')}>
			<Icon i="envelope" />
		</button>
		<button
			type="button"
			class="reset danger"
			onclick={remove}
			title={isDeletedForever(focused.folder) ? text('email.delete_forever') : text('generic.delete')}
		>
			<Icon i="trash" />
		</button>
	</div>

	<h2 class="subject">{focused.subject || text('email.no_subject')}</h2>
	{#if account}
		<span class="subtle icon-text"><Icon i="at" --size="14px" /> {account.name}</span>
	{/if}

	<div class="thread">
		{#each thread as email, i (email.id)}
			{#if email.folder == 'drafts'}
				<button type="button" class="reset draft" onclick={() => app.composer()?.editDraft(deepClone(email))}>
					<Icon i="pen" --size="14px" />
					<strong>{text('email.draft')}</strong>
					<span class="subtle">{email.snippet ?? ''}</span>
				</button>
			{:else}
				<ThreadMessage
					bind:email={thread[i]}
					bind:expanded={expanded[email.id]}
					labels={app.settings.labels}
					trusted={isTrusted(email, app.settings)}
					ontrust={trust}
					onreply={(email, all) => app.composer()?.reply(email, all)}
					onforward={email => app.composer()?.forward(email)}
				/>
			{/if}
		{/each}
	</div>
</div>

<style>
	.view-actions {
		display: flex;
		align-items: center;
		gap: 1.25em;

		a,
		button {
			display: inline-flex;
		}
	}

	.subject {
		margin: 0;
		overflow-wrap: anywhere;
	}

	.thread {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		display: flex;
		flex-direction: column;
	}

	.draft {
		display: flex;
		align-items: center;
		gap: 0.75em;
		padding: 0.75em 0;
		min-width: 0;
		text-align: left;

		span {
			overflow: hidden;
			text-overflow: ellipsis;
			white-space: nowrap;
		}
	}
</style>
