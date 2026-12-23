<script lang="ts">
	import type { SyncStore } from '@axium/client/sync';
	import { accountType, type AccountInfo } from '@axium/mobile/account';
	import { openApp } from '@axium/mobile/intents';
	import { attempt } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import type { Snippet } from 'svelte';
	import SyncIndicator from './SyncIndicator.svelte';
	import UserPicture from './UserPicture.svelte';

	const {
		title,
		account,
		sync,
		refresh,
		ontitle,
		children,
		...rest
	}: {
		title: string;
		account: AccountInfo;
		/** Shows whether this is up to date */
		sync?: SyncStore;
		/** Runs when the sync status is tapped */
		refresh?(): unknown;
		/** Runs when the title is tapped */
		ontitle?(): unknown;
		/** Actions shown between the sync status and the user's picture */
		children?: Snippet;
		[key: string]: unknown;
	} = $props();
</script>

<gridLayout rows="auto" columns="*, auto" class="AppHeader" {...rest}>
	<label col="0" class="app-title" text={title} verticalAlignment="middle" ontap={() => ontitle && attempt(ontitle)} />
	<stackLayout col="1" orientation="horizontal">
		{#if sync}
			<SyncIndicator store={sync} {refresh} verticalAlignment="middle" />
		{/if}
		{@render children?.()}
		<UserPicture
			user={{ id: account.userId, name: account.name }}
			size={34}
			verticalAlignment="middle"
			accessible
			accessibilityRole="button"
			accessibilityLabel={text('mobile.account.open')}
			ontap={() => openApp(accountType)}
		/>
	</stackLayout>
</gridLayout>

<style>
	.AppHeader {
		padding: 12 16 4 20;
	}

	.app-title {
		font-size: 24;
		color: var(--fg-strong);
	}
</style>
