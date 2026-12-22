<script lang="ts">
	import AccountGate from '@axium/mobile/components/AccountGate';
	import { text } from '@james-pre/locales';
	import Calendar from './Calendar.svelte';
</script>

<page actionBarHidden>
	<AccountGate appName={text('app_name.calendar')}>
		{#snippet children(account)}
			<Calendar {account} />
		{/snippet}
	</AccountGate>
</page>
