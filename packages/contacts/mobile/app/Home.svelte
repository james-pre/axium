<script lang="ts">
	import AccountGate from '@axium/mobile/components/AccountGate';
	import { text } from '@james-pre/locales';
	import Contacts from './Contacts.svelte';
</script>

<page actionBarHidden>
	<AccountGate appName={text('app_name.contacts')}>
		{#snippet children(account)}
			<Contacts {account} />
		{/snippet}
	</AccountGate>
</page>
