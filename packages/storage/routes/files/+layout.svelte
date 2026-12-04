<script lang="ts" module>
	import type { StorageItemMetadata } from '@axium/storage/common';

	export interface FolderState {
		id?: string;
		onAdd?(item: StorageItemMetadata, replaced?: string): void;
	}

	export const folder = $state<FolderState>({});
</script>

<script lang="ts">
	import { page } from '$app/state';
	import { text } from '@axium/client';
	import { SidebarLayout, TopBarContent } from '@axium/client/components';
	import { Usage } from '@axium/storage/components';
	import Add from './Add.svelte';

	let { children, data } = $props();
</script>

<TopBarContent name={text('app_name.files')} icon="folders" href="/files" />

<SidebarLayout tabs={data.tabs}>
	{#snippet top()}
		<Add parentId={folder.id} user={data.session?.user} onAdd={folder.onAdd} />
	{/snippet}

	{#snippet bottom()}
		<Usage userId={data.session?.userId} />
	{/snippet}

	{#key page.url.pathname}
		{@render children()}
	{/key}
</SidebarLayout>
