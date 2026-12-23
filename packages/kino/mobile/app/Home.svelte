<script lang="ts">
	import AccountGate from '@axium/mobile/components/AccountGate';
	import { text } from '@james-pre/locales';
	import Kino from './Kino.svelte';
</script>

<page actionBarHidden>
	<AccountGate appName={text('app_name.kino')}>
		{#snippet children(account)}
			<Kino {account} />
		{/snippet}
	</AccountGate>
</page>
