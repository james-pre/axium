<script lang="ts">
	import AccountGate from '@axium/mobile/components/AccountGate';
	import { text } from '@james-pre/locales';
	import Files from './Files.svelte';
</script>

<page actionBarHidden>
	<AccountGate appName={text('app_name.files')}>
		{#snippet children(account)}
			<Files {account} />
		{/snippet}
	</AccountGate>
</page>
