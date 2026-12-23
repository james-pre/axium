<script lang="ts">
	import { mediaDate, mediaKey, mediaTitle, releaseYear, type Media } from '@axium/kino/client';
	import { Template } from '@nativescript-community/svelte-native/components';
	import type { View } from '@nativescript/core';
	import MediaCard from './MediaCard.svelte';
	import { openMedia } from './screens.svelte';

	const {
		items,
		empty,
		refreshing,
		onrefresh,
		...rest
	}: {
		items: Media[];
		/** Shown when there are no items */
		empty: string;
		refreshing: boolean;
		onrefresh(): void;
		[key: string]: unknown;
	} = $props();

	/** All in device-independent pixels */
	const padding = 20,
		gap = 12,
		smallestWidth = 104,
		textHeight = 58;

	let width = $state(0);

	const columns = $derived(Math.max(3, Math.floor((width - padding * 2 + gap) / (smallestWidth + gap))));
	const cardWidth = $derived(Math.floor((width - padding * 2 - gap * (columns - 1)) / columns));

	const rows = $derived(Array.from({ length: Math.ceil(items.length / columns) }, (_, i) => items.slice(i * columns, (i + 1) * columns)));
</script>

<gridLayout {...rest} onlayoutChanged={event => (width = Math.floor((event.object as View).getActualSize().width))}>
	{#if width}
		<pullToRefresh {refreshing} {onrefresh}>
			{#key cardWidth}
				<listView items={rows} rowHeight={cardWidth * 1.5 + textHeight} separatorColor="transparent">
					<Template>
						{#snippet children({ item })}
							{const row = $derived(item as Media[])}
							<stackLayout orientation="horizontal" paddingLeft={padding} paddingTop={8}>
								{#each { length: columns }, i}
									{const media = $derived(row[i])}
									<MediaCard
										path={media?.poster_path}
										title={media ? mediaTitle(media) : ''}
										detail={media ? releaseYear(mediaDate(media)) : ''}
										width={cardWidth}
										marginRight={gap}
										visibility={media ? 'visible' : 'hidden'}
										ontap={() => openMedia(media)}
									/>
								{/each}
							</stackLayout>
						{/snippet}
					</Template>
				</listView>
			{/key}
		</pullToRefresh>
	{/if}

	{#if !items.length}
		<label class="subtle list-message" text={empty} textWrap verticalAlignment="top" />
	{/if}
</gridLayout>
