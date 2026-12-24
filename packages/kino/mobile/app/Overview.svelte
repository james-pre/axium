<script lang="ts">
	import { mediaDate, mediaKey, mediaTitle, releaseYear, targetLabel, type RecentEntry } from '@axium/kino/client';
	import { viewProgress, type KinoView } from '@axium/kino/common';
	import { downloads } from '@axium/kino/downloads';
	import { offline, offlineStatus, offlineText } from '@axium/kino/offline';
	import { attempt } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import Carousel from './Carousel.svelte';
	import MediaCard from './MediaCard.svelte';
	import { watchView } from './play';
	import { openMedia, openTarget, screens } from './screens.svelte';
	import { loadDownloadTitles, recentSearchEntries, store } from './store.svelte';

	const {
		refreshing,
		onrefresh,
		ontab,
		...rest
	}: {
		refreshing: boolean;
		onrefresh(): void;
		/** Opens one of the library's tabs */
		ontab(tab: 'movies' | 'tv'): void;
		[key: string]: unknown;
	} = $props();

	/** In device-independent pixels */
	const cardWidth = 116;

	/** How many titles are shown before opening the full list */
	const shownTitles = 15;

	const movies = $derived(store.movies ?? []);
	const shows = $derived(store.shows ?? []);
	const entries = $derived(recentSearchEntries());

	$effect(() => {
		void downloads.size;
		loadDownloadTitles();
	});

	function viewKey(view: KinoView): string {
		return view.type == 'movie' ? `movie:${view.movie.id}` : `tv:${view.show.id}`;
	}

	function viewDetail(view: KinoView): string {
		if (view.type == 'movie') return releaseYear(view.movie.release_date);
		const { season_number, episode_number, name } = view.episode;
		return `${text('kino.episode_code', { season: season_number, episode: episode_number })} ${name}`;
	}

	function entryDetail({ media, download }: RecentEntry): string {
		if (!download) return releaseYear(mediaDate(media));
		return [targetLabel(download.target), text(`kino.torrent.state.${download.state}`)].filter(Boolean).join(' ');
	}

	function entryProgress({ download }: RecentEntry): number | null | undefined {
		if (!download || download.state == 'failed') return undefined;
		return download.state == 'downloading' ? download.progress : null;
	}
</script>

<gridLayout {...rest}>
	<pullToRefresh {refreshing} {onrefresh}>
		<scrollView>
			<stackLayout class="Overview">
				{#if store.views.length}
					<Carousel title={text('page.kino.recently_watched')}>
						{#each store.views as view (viewKey(view))}
							<MediaCard
								path={view.type == 'movie' ? view.movie.poster_path : view.show.poster_path}
								title={view.type == 'movie' ? view.movie.title : view.show.name}
								detail={viewDetail(view)}
								progress={viewProgress(view) ?? undefined}
								width={cardWidth}
								marginRight={12}
								ontap={() => attempt(() => watchView(view))}
								onlongPress={() =>
									openMedia(
										view.type == 'movie' ? { type: 'movie', id: view.movie.id } : { type: 'tv', id: view.show.id }
									)}
							/>
						{/each}
					</Carousel>
				{/if}

				{#if offline.groups.length}
					<Carousel title={text('kino.offline.title')} onmore={() => screens.push({ kind: 'offline' })}>
						{#each offline.groups as { target, title, poster, items } (target.type + target.id)}
							{const status = $derived(offlineStatus(items))}
							<MediaCard
								path={poster}
								{title}
								detail={status.state != 'ready'
									? offlineText(status)
									: target.type == 'show'
										? text('kino.offline.episodes', { count: items.length })
										: ''}
								failed={status.state == 'failed'}
								progress={status.state == 'downloading' ? status.progress : undefined}
								width={cardWidth}
								marginRight={12}
								ontap={() => screens.push({ kind: target.type, id: target.id })}
							/>
						{/each}
					</Carousel>
				{/if}

				{#if entries.length}
					<Carousel title={text('page.kino.recently_searched')}>
						{#each entries as entry (entry.download?.hash ?? mediaKey(entry.media))}
							<MediaCard
								path={entry.media.poster_path}
								title={mediaTitle(entry.media)}
								detail={entryDetail(entry)}
								failed={entry.download?.state == 'failed'}
								progress={entryProgress(entry)}
								width={cardWidth}
								marginRight={12}
								ontap={() => (entry.download ? openTarget(entry.download.target) : openMedia(entry.media))}
							/>
						{/each}
					</Carousel>
				{/if}

				{#each [{ tab: 'movies' as const, title: 'page.kino.recent_movies' as const, items: movies }, { tab: 'tv' as const, title: 'page.kino.recent_tv' as const, items: shows }] as { tab, title, items } (tab)}
					{#if items.length}
						<Carousel title={text(title)} onmore={() => ontab(tab)}>
							{#each items.slice(0, shownTitles) as media (media.id)}
								<MediaCard
									path={media.poster_path}
									title={mediaTitle(media)}
									detail={releaseYear(mediaDate(media))}
									width={cardWidth}
									marginRight={12}
									ontap={() => openMedia(media)}
								/>
							{/each}
						</Carousel>
					{/if}
				{/each}

				{#if store.movies && !movies.length && !shows.length}
					<label class="subtle list-message" text={text('page.kino.empty')} textWrap />
				{/if}
			</stackLayout>
		</scrollView>
	</pullToRefresh>
</gridLayout>

<style>
	.Overview {
		padding: 8 0 24 0;
	}
</style>
