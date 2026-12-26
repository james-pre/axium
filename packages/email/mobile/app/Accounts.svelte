<script lang="ts">
	import { isBusy, problemText, removeAccount, statusText, syncAccount } from '@axium/email/client';
	import type { EmailAccount } from '@axium/email/common';
	import Icon from '@axium/mobile/components/Icon';
	import IconButton from '@axium/mobile/components/IconButton';
	import ProgressBar from '@axium/mobile/components/ProgressBar';
	import ellipsis from '@axium/mobile/icons/ellipsis-vertical';
	import pencil from '@axium/mobile/icons/pencil';
	import rotateRight from '@axium/mobile/icons/rotate-right';
	import trash from '@axium/mobile/icons/trash';
	import triangleExclamation from '@axium/mobile/icons/triangle-exclamation';
	import { confirmAction, showMenu, toast } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { onDestroy } from 'svelte';
	import { openScreen } from './screens.svelte';
	import { loadAccount, loadAccounts, store } from './store.svelte';

	const accounts = $derived(store.user.accounts ?? []);

	/** How often the state of the accounts is updated, in milliseconds */
	const refreshInterval = 3000;

	const timer = setInterval(() => {
		if (accounts.some(account => isBusy(account) || !account.synced)) void loadAccounts().catch(() => {});
	}, refreshInterval);
	onDestroy(() => clearInterval(timer));

	void loadAccounts().catch(() => {});

	async function remove(account: EmailAccount): Promise<void> {
		const message = text('email.accounts.remove_confirm', { name: account.name });
		if (!(await confirmAction(message, text('email.accounts.remove')))) return;
		await removeAccount(account);
		toast(text('email.accounts.removed'));
		await loadAccount();
	}

	function openMenu(account: EmailAccount): Promise<void> {
		return showMenu(
			{ header: account.name },
			{ icon: rotateRight, text: text('email.accounts.sync'), action: () => syncAccount(account) },
			{ icon: pencil, text: text('email.accounts.edit'), action: () => openScreen({ kind: 'account', id: account.id }) },
			{ icon: trash, text: text('email.accounts.remove'), action: () => remove(account) }
		);
	}
</script>

<label class="heading" text={text('email.accounts.$title')} />
<label class="subtle help" text={text('email.accounts.help')} textWrap />
{#each accounts as account (account.id)}
	<gridLayout columns="*, auto" class="entry">
		<stackLayout col="0" class="account" ontap={() => openScreen({ kind: 'account', id: account.id })}>
			<label text={account.name} />
			{#if account.name != account.address}<label class="subtle" text={account.address} />{/if}
			<gridLayout columns="auto, *">
				{#if problemText(account)}
					<Icon col="0" icon={triangleExclamation} size={13} class="warning" marginRight={8} verticalAlignment="middle" />
				{/if}
				<label col="1" class="subtle" text={statusText(account)} textWrap />
			</gridLayout>
			{#if isBusy(account)}
				<ProgressBar value={account.total ? Math.min(account.imported / account.total, 1) : null} marginTop={6} />
			{/if}
		</stackLayout>
		<IconButton col="1" icon={ellipsis} size={16} label={text('mobile.more')} ontap={() => openMenu(account)} />
	</gridLayout>
{/each}
<button
	class="secondary add"
	text={text('email.accounts.add')}
	horizontalAlignment="left"
	ontap={() => openScreen({ kind: 'account', id: null })}
/>

<style>
	.heading {
		margin: 20 20 4 20;
	}

	.help {
		margin: 0 20 4 20;
	}

	.entry {
		padding: 4 8 4 20;
	}

	.account {
		padding: 8 0;
	}

	.add {
		margin: 8 20;
	}
</style>
