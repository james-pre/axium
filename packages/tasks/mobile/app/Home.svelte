<script lang="ts">
	import AccountGate from '@axium/mobile/components/AccountGate';
	import { text } from '@james-pre/locales';
	import Tasks from './Tasks.svelte';
</script>

<page actionBarHidden={true}>
	<AccountGate appName={text('app_name.tasks')}>
		{#snippet children(account)}
			<Tasks {account} />
		{/snippet}
	</AccountGate>
</page>
