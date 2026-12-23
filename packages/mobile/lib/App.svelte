<!--
	@component
	The root view of a plugin's app, which shows its content once the user is signed in.
-->

<script lang="ts">
	import type { AccountInfo } from '@axium/mobile/account';
	import { text } from '@james-pre/locales';
	import type { Component } from 'svelte';
	import AccountGate from './AccountGate.svelte';

	const { app, content: Content }: { app: string; content: Component<{ account: AccountInfo }> } = $props();
</script>

<page actionBarHidden>
	<AccountGate appName={text(`app_name.${app}` as 'app_name.files')}>
		{#snippet children(account)}
			<Content {account} />
		{/snippet}
	</AccountGate>
</page>
