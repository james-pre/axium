<script lang="ts">
	import { text } from '@axium/client';
	import { Icon, ProgressBar } from '@axium/client/components';
	import { confirm } from '@axium/client/dialogs';
	import { toast } from '@axium/client/toast';
	import type { OfflineItem } from '@axium/kino/client';
	import { Poster } from '@axium/kino/components';
	import { offline, offlineStatus, offlineText } from '@axium/kino/offline';
	import { bytes } from 'utilium/format';

	async function remove(items: OfflineItem[], message: string, confirmText: string) {
		if (!(await confirm(message, { confirmText, danger: true }))) return;
		await offline.remove(items).catch(error => toast('error', error));
	}

	function pageOf({ target }: OfflineItem): string {
		return target.type == 'movie' ? `/movies/${target.id}` : `/tv/${target.id}/${target.season}/${target.episode}`;
	}

	function removeNamed(items: OfflineItem[], name: string) {
		return remove(items, text('kino.offline.remove_confirm', { name }), text('kino.offline.remove_action'));
	}
</script>

<svelte:head>
	<title>{text('kino.offline.title')}</title>
</svelte:head>

{#snippet actions(items: OfflineItem[], name: string)}
	{#if items.some(item => item.state == 'failed')}
		<button
			class="reset"
			title={text('kino.offline.retry')}
			aria-label={text('kino.offline.retry')}
			onclick={() => offline.retry(items).catch(error => toast('error', error))}
		>
			<Icon i="arrow-rotate-right" />
		</button>
	{/if}
	<button
		class="reset"
		title={text('kino.offline.remove')}
		aria-label={text('kino.offline.remove')}
		onclick={() => removeNamed(items, name)}
	>
		<Icon i="trash" />
	</button>
{/snippet}

{#snippet state(items: OfflineItem[])}
	{const status = $derived(offlineStatus(items))}
	{#if status.state != 'ready'}
		<span class={['subtle', status.state == 'failed' && 'error']}>
			{status.state == 'failed' && status.detail ? status.detail : offlineText(status)}
		</span>
	{/if}
	{#if status.state == 'downloading'}
		<ProgressBar value={status.progress} />
	{/if}
{/snippet}

<h1>{text('kino.offline.title')}</h1>

{#if !offline.groups.length}
	<p class="subtle">{text('kino.offline.empty')}</p>
{:else}
	<div class="summary">
		<span>{text('kino.offline.used', { size: bytes(offline.items.reduce((total, item) => total + item.saved, 0)) })}</span>
		{#if offline.free !== undefined}
			<span class="subtle">{text('kino.offline.free', { size: bytes(offline.free) })}</span>
		{/if}
		<button
			class="icon-text danger"
			onclick={() => remove(offline.items, text('kino.offline.remove_all_confirm'), text('kino.offline.remove_action'))}
		>
			<Icon i="trash" />
			{text('kino.offline.remove_all')}
		</button>
	</div>

	<div class="groups">
		{#each offline.groups as { target, title, poster, items } (target.type + target.id)}
			<div class="group">
				<div class="row">
					<a class="poster" href={target.type == 'movie' ? `/movies/${target.id}` : `/tv/${target.id}`}>
						<Poster path={poster} type="poster" size="w185" alt={title} />
					</a>
					<div class="info">
						<a href={target.type == 'movie' ? `/movies/${target.id}` : `/tv/${target.id}`}>{title}</a>
						{#if target.type == 'show'}
							<span class="subtle">{text('kino.offline.episodes', { count: items.length })}</span>
						{/if}
						{@render state(items)}
					</div>
					<span class="subtle size">{bytes(offlineStatus(items).size)}</span>
					{@render actions(items, title)}
				</div>

				{#if target.type == 'show'}
					<details>
						<summary>{text('kino.episodes')}</summary>
						{#each items as item (pageOf(item))}
							<div class="row episode">
								{#if item.target.type == 'episode'}
									<span class="subtle code">
										{text('kino.episode_code', { season: item.target.season, episode: item.target.episode })}
									</span>
								{/if}
								<div class="info">
									<a href={pageOf(item)}>{item.title}</a>
									{@render state([item])}
								</div>
								<span class="subtle size">{bytes(item.size)}</span>
								{@render actions([item], item.title)}
							</div>
						{/each}
					</details>
				{/if}
			</div>
		{/each}
	</div>
{/if}

<style>
	h1 {
		margin: 0;
	}

	.summary {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 1em;

		button {
			margin-left: auto;
		}
	}

	.summary,
	.groups {
		max-width: 50em;
	}

	.groups {
		display: flex;
		flex-direction: column;
		gap: 0.75em;
	}

	.group {
		padding: 0.75em;
		border-radius: 0.75em;
		background-color: var(--bg-alt);
	}

	.row {
		display: flex;
		align-items: center;
		gap: 1em;

		a {
			color: inherit;
			text-decoration: none;
		}
	}

	.poster {
		width: 3.5em;
		flex-shrink: 0;
	}

	.info {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: 0.25em;
		min-width: 0;
	}

	.size,
	.code {
		font-variant-numeric: tabular-nums;
	}

	details {
		margin-top: 0.5em;
	}

	summary {
		cursor: pointer;
	}

	.episode {
		padding: 0.5em 0;
	}

	.error {
		color: var(--fg-error);
	}
</style>
