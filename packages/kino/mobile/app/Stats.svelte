<script lang="ts">
	import { text } from '@james-pre/locales';
	import { offline } from '@axium/kino/offline';
	import Icon from '@axium/mobile/components/Icon';
	import chevronRight from '@axium/mobile/icons/chevron-right';
	import Poster from './Poster.svelte';
	import { openMedia, screens } from './screens.svelte';
	import { store } from './store.svelte';

	const { refreshing, onrefresh, ...rest }: { refreshing: boolean; onrefresh(): void; [key: string]: unknown } = $props();
</script>

{#snippet row(label: string, value: string)}
	<gridLayout rows="auto" columns="*, auto" class="stat">
		<label col="0" text={label} />
		<label col="1" class="subtle" text={value} />
	</gridLayout>
{/snippet}

<gridLayout {...rest}>
	<pullToRefresh {refreshing} {onrefresh}>
		<scrollView>
			<stackLayout class="Stats">
				<gridLayout rows="auto" columns="*, auto, auto" class="stat" ontap={() => screens.push({ kind: 'offline' })}>
					<label col="0" text={text('kino.offline.title')} verticalAlignment="middle" />
					<label col="1" class="subtle" text={offline.used.toLocaleString()} verticalAlignment="middle" />
					<Icon col="2" icon={chevronRight} size={13} class="subtle" verticalAlignment="middle" marginLeft={10} />
				</gridLayout>
				{#if store.stats}
					{const { counts, size, images, downloads, watched, largest } = $derived(store.stats)}

					<gridLayout rows="auto" columns="*, *, *" class="counts">
						{#each [{ count: counts.movies, label: text('page.kino.stats.movies') }, { count: counts.shows, label: text('page.kino.stats.shows') }, { count: counts.episodes, label: text('page.kino.stats.episodes') }] as { count, label }, index (label)}
							<stackLayout col={index} class="count">
								<label class="number" text={String(count)} horizontalAlignment="center" />
								<label class="subtle" text={label} horizontalAlignment="center" />
							</stackLayout>
						{/each}
					</gridLayout>

					<label class="heading" text={text('page.kino.stats.storage')} />
					{@render row(text('page.kino.stats.library'), size.movies.add(size.tv).toLocaleString())}
					{@render row(text('page.kino.stats.movies'), size.movies.toLocaleString())}
					{@render row(text('page.kino.stats.shows'), size.tv.toLocaleString())}
					{@render row(
						text('page.kino.stats.image_cache'),
						images.limit === null
							? images.size.toLocaleString()
							: text('page.kino.stats.of_limit', { size: images.size.toLocaleString(), limit: images.limit.toLocaleString() })
					)}

					{#if downloads}
						<label class="heading" text={text('page.kino.stats.downloads')} />
						{@render row(text('page.kino.stats.downloading'), String(downloads.active))}
						{@render row(text('page.kino.stats.seeding'), String(downloads.seeding))}
					{/if}

					<label class="heading" text={text('page.kino.stats.watched')} />
					{@render row(text('page.kino.stats.movies'), String(watched.movies))}
					{@render row(text('page.kino.stats.episodes'), String(watched.episodes))}

					<label class="heading" text={text('page.kino.stats.largest')} />
					{#each largest as item (item.type + item.id)}
						<gridLayout rows="auto, auto" columns="auto, *, auto" class="largest" ontap={() => openMedia(item)}>
							<Poster rowSpan="2" col="0" path={item.poster_path} size="w92" width={36} radius={4} marginRight={16} />
							<label row="0" col="1" text={item.name} verticalAlignment="bottom" maxLines={1} />
							<label
								row="1"
								col="1"
								class="subtle"
								text={text(item.type == 'movie' ? 'kino.search.movie' : 'kino.search.tv')}
								verticalAlignment="top"
							/>
							<label
								rowSpan="2"
								col="2"
								class="subtle"
								text={item.size.toLocaleString()}
								verticalAlignment="middle"
								marginLeft={12}
							/>
						</gridLayout>
					{:else}
						<label class="subtle stat" text={text('page.kino.stats.empty')} textWrap />
					{/each}
				{/if}
			</stackLayout>
		</scrollView>
	</pullToRefresh>

	{#if !store.stats && refreshing}
		<activityIndicator busy verticalAlignment="top" marginTop={32} />
	{/if}
</gridLayout>

<style>
	.Stats {
		padding-bottom: 24;
	}

	.counts {
		padding: 8 12;
	}

	.count {
		margin: 4;
		padding: 16 4;
		border-radius: 12;
		background-color: var(--bg-alt);
	}

	.number {
		font-size: 24;
		font-weight: bold;
		color: var(--fg-strong);
	}

	.heading {
		margin: 20 20 4 20;
	}

	.stat {
		padding: 6 20;
	}

	.largest {
		padding: 6 20;
	}
</style>
