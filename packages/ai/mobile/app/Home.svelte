<script lang="ts">
	import AccountGate from '@axium/mobile/components/AccountGate';
	import { text } from '@james-pre/locales';
	import Main from './Main.svelte';
</script>

<page actionBarHidden>
	<AccountGate appName={text('app_name.ai')}>
		{#snippet children(account)}
			<Main {account} />
		{/snippet}
	</AccountGate>
</page>
