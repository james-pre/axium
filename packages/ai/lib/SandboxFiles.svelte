<script lang="ts">
	import type * as ai from '@axium/ai/common';
	import { fetchAPI, text } from '@axium/client';
	import { Icon } from '@axium/client/components';
	import { forPath } from '@axium/core/icons';
	import { bytes as formatBytes } from 'utilium/format';
	import { downloadURL } from '@axium/ai/client/sandbox';

	const { conversationId }: { conversationId: string } = $props();

	const dialogId = $derived('ai-sandbox-files-' + conversationId);

	let listing = $state<ai.SandboxFiles>(),
		error = $state<string>(),
		loading = $state(false),
		search = $state(''),
		latest = 0,
		searchTimeout: ReturnType<typeof setTimeout> | undefined;

	/** How long after typing stops to search */
	const searchDelay = Temporal.Duration.from({ milliseconds: 250 });

	async function load() {
		const request = ++latest;
		loading = true;
		error = undefined;
		try {
			const result = await fetchAPI('GET', 'ai/sandbox/:id', search.trim() ? { search: search.trim() } : {}, conversationId);
			if (request == latest) listing = result;
		} catch (cause) {
			if (request == latest) error = cause instanceof Error ? cause.message : String(cause);
		} finally {
			if (request == latest) loading = false;
		}
	}

	function searchLater() {
		clearTimeout(searchTimeout);
		searchTimeout = setTimeout(load, searchDelay.total('milliseconds'));
	}

	$effect(() => () => clearTimeout(searchTimeout));

	function split(path: string): { name: string; folder: string } {
		const slash = path.lastIndexOf('/');
		return { name: path.slice(slash + 1), folder: path.slice(0, Math.max(slash, 0)) };
	}
</script>

<button
	class="reset files"
	command="show-modal"
	commandfor={dialogId}
	title={text('ai.sandbox.files')}
	aria-label={text('ai.sandbox.files')}
	onclick={load}
>
	<Icon i="folder-open" />
</button>

<dialog id={dialogId}>
	<h3>{text('ai.sandbox.files')}</h3>
	<input type="search" class="search" bind:value={search} placeholder={text('ai.sandbox.search')} oninput={searchLater} />
	{#if error}
		<p class="error">{error}</p>
	{:else if loading && !listing}
		<p class="subtle">{text('ai.sandbox.loading')}</p>
	{:else if !listing?.files.length}
		<p class="subtle">{search.trim() ? text('ai.sandbox.no_results') : text('ai.sandbox.empty')}</p>
	{:else}
		<div class={['list', loading && 'loading']}>
			{#each listing.files as file (file.path)}
				{const { name, folder } = split(file.path)}
				<a class="file" href={downloadURL(conversationId, file.path)} download={name}>
					<Icon i={forPath(file.path)} --size="16px" />
					<span class="path">
						<span class="name">{name}</span>
						{#if folder}<span class="folder subtle">{folder}</span>{/if}
					</span>
					<span class="modified subtle">
						{file.modified.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
					</span>
					<span class="size subtle">{formatBytes(file.size)}</span>
					<Icon i="download" --size="14px" />
				</a>
			{/each}
		</div>
		{#if listing.truncated}
			<p class="subtle">{text('ai.sandbox.truncated', { count: listing.files.length })}</p>
		{/if}
	{/if}
	<button command="close" commandfor={dialogId}>{text('generic.done')}</button>
</dialog>

<style>
	.files {
		display: inline-flex;
		padding: 0.25em;
	}

	dialog {
		width: 56em;
		container: sandbox-files / inline-size;

		h3 {
			margin-top: 0;
		}
	}

	.search {
		width: 100%;
		margin-bottom: 0.75em;
	}

	.list {
		display: flex;
		flex-direction: column;
		gap: 0.25em;
		height: 60vh;
		margin-bottom: 1em;
		overflow-y: auto;

		&.loading {
			opacity: 60%;
		}
	}

	.file {
		display: flex;
		align-items: center;
		gap: 0.75em;
		padding: 0.5em 0.75em;
		border-radius: 0.5em;
		color: inherit;
		text-decoration: none;

		&:hover {
			background-color: var(--bg-alt);
		}

		.path {
			display: flex;
			flex: 1;
			flex-direction: column;
			min-width: 0;

			> * {
				overflow: hidden;
				text-overflow: ellipsis;
				white-space: nowrap;
			}
		}

		.folder {
			font-size: 0.85em;
		}

		.modified,
		.size {
			flex-shrink: 0;
			font-size: 0.9em;
		}

		.size {
			min-width: 5em;
			text-align: right;
		}
	}

	@container sandbox-files (width < 36em) {
		.file .modified {
			display: none;
		}
	}

	.error {
		color: var(--fg-error);
	}
</style>
