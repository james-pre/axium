<script lang="ts">
	import type * as ai from '@axium/ai/common';
	import { fetchAPI } from '@axium/client/requests';
	import Icon from '@axium/mobile/components/Icon';
	import Overlay from '@axium/mobile/components/Overlay';
	import { attempt, errorMessage } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { Template } from '@nativescript-community/svelte-native/components';
	import { onDestroy } from 'svelte';
	import { bytes } from 'utilium/format';
	import { fileMenu, iconForFile, nameOf } from './files';
	import { closeOnBack } from './screens.svelte';

	const {
		conversationId,
		onclose,
		...rest
	}: {
		conversationId: string;
		onclose(): void;
		[key: string]: unknown;
	} = $props();

	/** How long after typing stops to search */
	const searchDelay = Temporal.Duration.from({ milliseconds: 250 });

	let listing = $state.raw<ai.SandboxFiles | null>(null),
		error = $state<string | null>(null),
		loading = $state(false),
		search = $state('');

	/** Counts requests, so an older one never replaces a newer one's results */
	let latest = 0;

	async function load(): Promise<void> {
		const request = ++latest;
		const query = search.trim();
		loading = true;
		error = null;
		try {
			const result = await fetchAPI('GET', 'ai/sandbox/:id', query ? { search: query } : {}, conversationId);
			if (request == latest) listing = result;
		} catch (thrown) {
			if (request == latest) error = errorMessage(thrown);
		} finally {
			if (request == latest) loading = false;
		}
	}

	let isFirst = true;

	$effect(() => {
		void search;
		const timeout = setTimeout(load, isFirst ? 0 : searchDelay.total('milliseconds'));
		isFirst = false;
		return () => clearTimeout(timeout);
	});

	function details({ path, size, modified }: ai.SandboxFile): string {
		const folder = path.slice(0, Math.max(path.lastIndexOf('/'), 0));
		return [folder, bytes(size), modified.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })]
			.filter(Boolean)
			.join('   ');
	}

	onDestroy(closeOnBack(() => onclose()));
</script>

<Overlay title={text('ai.sandbox.files')} {onclose} {...rest}>
	<gridLayout rows="auto, *, auto">
		<textField
			row="0"
			bind:text={search}
			hint={text('ai.sandbox.search')}
			autocorrect={false}
			autocapitalizationType="none"
			margin="4 16 8 16"
		/>
		<gridLayout row="1">
			{#if error}
				<label class="error list-message" text={error} textWrap verticalAlignment="top" />
			{:else if !listing}
				<activityIndicator busy verticalAlignment="top" marginTop={32} />
			{:else if !listing.files.length}
				<label
					class="subtle list-message"
					text={text(search.trim() ? 'ai.sandbox.no_results' : 'ai.sandbox.empty')}
					verticalAlignment="top"
				/>
			{:else}
				<pullToRefresh refreshing={loading} onrefresh={load}>
					<listView
						items={listing.files}
						separatorColor="transparent"
						onitemTap={event => attempt(() => fileMenu(conversationId, listing!.files[event.index].path))}
					>
						<Template>
							{#snippet children({ item })}
								{const file = $derived(item as ai.SandboxFile)}
								<gridLayout columns="auto, *" class="file">
									<Icon col="0" icon={iconForFile(file.path)} size={20} verticalAlignment="middle" marginRight={16} />
									<stackLayout col="1">
										<label text={nameOf(file.path)} maxLines={1} />
										<label class="subtle" text={details(file)} maxLines={1} fontSize={13} />
									</stackLayout>
								</gridLayout>
							{/snippet}
						</Template>
					</listView>
				</pullToRefresh>
			{/if}
		</gridLayout>
		{#if listing?.truncated}
			<label row="2" class="subtle" text={text('ai.sandbox.truncated', { count: listing.files.length })} padding="8 20 16 20" />
		{/if}
	</gridLayout>
</Overlay>

<style>
	.file {
		padding: 10 20;
	}
</style>
