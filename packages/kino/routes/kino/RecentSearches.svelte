<script lang="ts">
	import { text } from '@axium/client';
	import {
		getAddOptions,
		getTargetMedia,
		mediaDate,
		mediaKey,
		mediaTitle,
		pinnedDownloads,
		recentEntries,
		releaseYear,
		targetKey,
		targetLabel,
		type Media,
		type RecentEntry,
	} from '@axium/kino/client';
	import type { KinoSearchResults } from '@axium/kino/common';
	import * as io from 'ioium';
	import { SvelteMap } from 'svelte/reactivity';
	import { downloads, watchDownloads } from '@axium/kino/downloads';
	import { CardGrid, MediaCard } from '@axium/kino/components';

	/** Recently searched media, most recent first. Media being downloaded is pinned ahead of it. */
	const { items }: { items: KinoSearchResults } = $props();

	if ((await getAddOptions()).downloads) void watchDownloads();

	const pinned = $derived(pinnedDownloads(downloads.values()));

	/** Media for downloads that weren't searched for recently */
	const fetched = new SvelteMap<string, Media>();
	const requested = new Set<string>();

	$effect(() => {
		const searched = new Set(items.map(mediaKey));

		for (const { target } of pinned) {
			const key = targetKey(target);
			if (searched.has(key) || requested.has(key)) continue;
			requested.add(key);

			getTargetMedia(target).then(
				loaded => fetched.set(key, loaded),
				error => io.debug('Kino: could not load a download’s metadata: ' + io.errorText(error))
			);
		}
	});

	const entries = $derived(recentEntries(items, pinned, fetched));

	function href({ media, download }: RecentEntry): string {
		if (media.type == 'movie') return `/movies/${media.id}`;
		const target = download?.target;
		if (target?.type == 'season') return `/tv/${media.id}/${target.season}`;
		if (target?.type == 'episode') return `/tv/${media.id}/${target.season}/${target.episode}`;
		return `/tv/${media.id}`;
	}
</script>

{#if entries.length}
	<section class="RecentSearches">
		<h2>{text('page.kino.recently_searched')}</h2>

		<CardGrid>
			{#each entries as entry (entry.download?.hash ?? mediaKey(entry.media))}
				{const { media, download } = entry}
				<MediaCard
					href={href(entry)}
					title={mediaTitle(media)}
					poster={media.poster_path}
					progress={download && download.state != 'failed'
						? download.state == 'downloading'
							? download.progress
							: null
						: undefined}
					details={download
						? [targetLabel(download.target), text(`kino.torrent.state.${download.state}`)].filter(Boolean).join(' · ')
						: releaseYear(mediaDate(media))}
					failed={download?.state == 'failed'}
				/>
			{/each}
		</CardGrid>
	</section>
{/if}

<style>
	.RecentSearches {
		display: flex;
		flex-direction: column;
		gap: 0.75em;
	}

	h2 {
		margin: 0;
		font-size: 1.15em;
	}
</style>
