<script lang="ts">
	import type { AccountInfo } from '@axium/mobile/account';
	import AppPreferences from '@axium/mobile/components/AppPreferences';
	import Icon from '@axium/mobile/components/Icon';
	import NumberBar from '@axium/mobile/components/NumberBar';
	import chevronRight from '@axium/mobile/icons/chevron-right';
	import { text } from '@james-pre/locales';
	import { bytes } from 'utilium/format';
	import { loadUsage, store } from './store.svelte';

	const { account, onlargest, ...rest }: { account: AccountInfo; onlargest(): void; [key: string]: unknown } = $props();

	/** In bytes */
	const limit = $derived(store.usage ? Number(store.usage.limits.user_size) * 1_000_000 : 0);

	/** Loads the usage again whenever the files change. */
	$effect(() => {
		void store.items;
		void loadUsage(account.userId);
	});
</script>

<scrollView {...rest}>
	<stackLayout class="Settings">
		<label class="heading" text={text('page.files.usage.heading')} />
		{#if store.usage}
			<NumberBar
				max={limit}
				value={Number(store.usage.usedBytes)}
				text={limit
					? text('page.files.usage.bar_text', { used: bytes(store.usage.usedBytes), total: bytes(limit) })
					: text('page.files.usage.bar_text_unlimited', { used: bytes(store.usage.usedBytes) })}
				margin="8 20"
			/>
		{:else}
			<activityIndicator busy horizontalAlignment="left" marginLeft={20} />
		{/if}
		<gridLayout columns="*, auto" class="row" ontap={onlargest}>
			<label col="0" text={text('storage.mobile.largest_files')} verticalAlignment="middle" />
			<Icon col="1" icon={chevronRight} size={14} verticalAlignment="middle" />
		</gridLayout>

		<label class="heading" text={text('generic.preferences')} />
		<stackLayout class="preferences">
			<AppPreferences userId={account.userId} appId="files" onsave={saved => (store.preferences = saved)} />
		</stackLayout>
	</stackLayout>
</scrollView>

<style>
	.Settings {
		padding-bottom: 24;
	}

	.heading {
		margin: 20 20 4 20;
	}

	.row {
		padding: 14 20;
	}

	.preferences {
		padding: 0 20;
	}
</style>
