<script lang="ts">
	import { invalidate } from '$app/navigation';
	import { text } from '@axium/client';
	import { Icon, ProgressBar } from '@axium/client/components';
	import { confirm } from '@axium/client/dialogs';
	import { toast, toastStatus } from '@axium/client/toast';
	import { isBusy, loadAccounts, problemText, removeAccount, statusText, syncAccount } from '@axium/email/client';
	import type { EmailAccount } from '@axium/email/common';
	import AccountDialog from './AccountDialog.svelte';

	const {
		userId,
		accounts,
		onchange,
	}: {
		userId: string;
		accounts: EmailAccount[];
		/** Called when labels or accounts are different on the server */
		onchange(): Promise<unknown>;
	} = $props();

	/** How often the progress of an import is updated */
	const refreshInterval = Temporal.Duration.from({ seconds: 2 });

	let shown = $derived(accounts),
		edited = $state.raw<EmailAccount | 'new'>();

	const isUpdating = $derived(shown.some(account => isBusy(account) || !account.synced));

	$effect(() => {
		if (!isUpdating) return;
		const timer = setInterval(async () => {
			const updated = await loadAccounts(userId).catch(() => null);
			if (!updated) return;
			const isFinished = updated.some(account => account.isImported && !shown.find(({ id }) => id == account.id)?.isImported);
			shown = updated;
			if (isFinished) await onchange();
		}, refreshInterval.total('milliseconds'));
		return () => clearInterval(timer);
	});

	async function saved(account: EmailAccount) {
		shown = shown.some(({ id }) => id == account.id)
			? shown.map(other => (other.id == account.id ? account : other))
			: [...shown, account];
		await invalidate('email:accounts');
	}

	async function check(account: EmailAccount) {
		try {
			await syncAccount(account);
			shown = shown.map(other => (other.id == account.id ? { ...other, synced: null, problem: null } : other));
		} catch (error) {
			void toast('error', error);
		}
	}

	async function remove(account: EmailAccount) {
		const message = text('email.accounts.remove_confirm', { name: account.name });
		if (!(await confirm(message, { danger: true, confirmText: text('email.accounts.remove') }))) return;
		await toastStatus(removeAccount(account).then(onchange), text('email.accounts.removed'));
	}
</script>

<section>
	<h3>{text('email.accounts.$title')}</h3>
	<p class="subtle">{text('email.accounts.help')}</p>
	{#each shown as account (account.id)}
		{const problem = $derived(problemText(account))}
		<div class="account">
			<div class="details">
				<span>{account.name}</span>
				{#if account.name != account.address}<span class="subtle">{account.address}</span>{/if}
				<span class={['icon-text', problem ? 'problem' : 'subtle']}>
					{#if problem}<Icon i="triangle-exclamation" --size="14px" --fill="var(--fg-warning)" />{/if}
					<span>{statusText(account)}</span>
				</span>
				{#if isBusy(account)}
					<ProgressBar value={account.total ? Math.min(account.imported / account.total, 1) : null} />
				{/if}
			</div>
			<button type="button" class="reset" title={text('email.accounts.sync')} onclick={() => check(account)}>
				<Icon i="rotate-right" --size="16px" />
			</button>
			<button type="button" class="reset" title={text('email.accounts.edit')} onclick={() => (edited = account)}>
				<Icon i="pencil" --size="16px" />
			</button>
			<button type="button" class="reset" title={text('email.accounts.remove')} onclick={() => remove(account)}>
				<Icon i="trash" --size="16px" />
			</button>
		</div>
	{/each}
	<button type="button" onclick={() => (edited = 'new')}>{text('email.accounts.add')}</button>
</section>

{#if edited}
	<AccountDialog {userId} account={edited == 'new' ? undefined : edited} onsave={saved} onclose={() => (edited = undefined)} />
{/if}

<style>
	section {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.75em;
		max-width: 44em;
		margin-bottom: 2.5em;
	}

	h3,
	p {
		margin: 0;
	}

	.account {
		display: flex;
		align-items: center;
		gap: 0.75em;
		width: 100%;

		button {
			display: inline-flex;
			flex-shrink: 0;
		}
	}

	.details {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 0.15em;
		min-width: 0;
		overflow-wrap: anywhere;
	}
</style>
