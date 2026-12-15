<script lang="ts">
	import { accountInfo, currentAccount, type AccountInfo } from '@axium/mobile/account';
	import { onIntent } from '@axium/mobile/intents';
	import type { NewSessionResponse } from '@axium/core/auth';
	import { text } from '@james-pre/locales';
	import { Utils } from '@nativescript/core';
	import { onDestroy } from 'svelte';
	import Account from './Account.svelte';
	import Login from './Login.svelte';
	import { completeRequest, pendingRequest } from './requests';
	import { saveSession, useAccount } from './session';

	function loadAccount(): AccountInfo | null {
		const account = currentAccount();
		return account && accountInfo(account);
	}

	let account = $state(loadAccount()),
		request = $state.raw(pendingRequest),
		expired = $state(!useAccount());

	onDestroy(
		onIntent(() => {
			request = pendingRequest;
			account = loadAccount();
		})
	);

	const renewing = $derived(request?.account ?? (expired && account ? account.account : null));

	async function signedIn(origin: string, session: Pick<NewSessionResponse, 'token'>) {
		account = accountInfo(await saveSession(origin, session));
		expired = false;
		if (!completeRequest(currentAccount()!, session.token)) return;
		request = null;
		Utils.android.getCurrentActivity()?.finish();
	}
</script>

<page>
	<actionBar title={text('mobile.app_name')} />
	{#if !account || renewing}
		<Login server={account?.server} {renewing} onsignedin={signedIn} />
	{:else}
		<Account onended={() => (account = null)} onexpired={() => (expired = true)} />
	{/if}
</page>
