<script lang="ts">
	import { preferencesSchema } from '@axium/ai/client/preferences';
	import { isUsable } from '@axium/ai/common';
	import type { AccountInfo } from '@axium/mobile/account';
	import AppPreferences from '@axium/mobile/components/AppPreferences';
	import { store } from './store.svelte';

	const { account }: { account: AccountInfo } = $props();

	const schema = $derived(preferencesSchema((store.setup?.models.models ?? []).filter(isUsable)));
</script>

<scrollView>
	<stackLayout class="Settings">
		<AppPreferences userId={account.userId} appId="ai" {schema} onsave={saved => store.setup && (store.setup.preferences = saved)} />
	</stackLayout>
</scrollView>

<style>
	.Settings {
		padding: 8 20 32 20;
	}
</style>
