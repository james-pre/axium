<script lang="ts">
	import AccountGate from '@axium/mobile/components/AccountGate';
	import { text } from '@james-pre/locales';
	import Notes from './Notes.svelte';
</script>

<page actionBarHidden={true}>
	<AccountGate appName={text('app_name.notes')}>
		{#snippet children(account)}
			<Notes {account} />
		{/snippet}
	</AccountGate>
</page>
