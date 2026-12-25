<script lang="ts">
	import { mediaDate, mediaKey, mediaTitle, recordSearchPick, releaseYear, searchMedia, type Media } from '@axium/kino/client';
	import Overlay from '@axium/mobile/components/Overlay';
	import { attempt, confirmAction, errorMessage, focusField } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { Utils } from '@nativescript/core';
	import Poster from './Poster.svelte';
	import { openMedia } from './screens.svelte';
	import { store } from './store.svelte';
	import { shared, titleIn, uploadShared } from './uploads.svelte';

	const { onclose, ...rest }: { onclose(): void; [key: string]: unknown } = $props();

	/** How long to wait for more typing before searching */
	const searchDelay = Temporal.Duration.from({ milliseconds: 300 });

	const filters = [undefined, 'movie', 'tv'] as const;

	let search = $state(shared.files.length ? titleIn(shared.files[0]) : ''),
		filter = $state<(typeof filters)[number]>(),
		results = $state.raw<Media[] | null>(null),
		error = $state<string | null>(null);

	const query = $derived(search.trim());
	const shown = $derived(query ? results : store.searches.filter(({ type }) => !filter || type == filter));

	$effect(() => {
		const searched = query,
			type = filter;
		error = null;
		if (!searched) {
			results = null;
			return;
		}

		let current = true;
		const timeout = setTimeout(async () => {
			try {
				const found = await searchMedia(searched, type);
				if (current) results = found;
			} catch (thrown) {
				if (!current) return;
				results = null;
				error = errorMessage(thrown);
			}
		}, searchDelay.total('milliseconds'));

		return () => {
			current = false;
			clearTimeout(timeout);
		};
	});

	/** Uploads what another app shared, once the user confirms what it is. */
	async function addShared(media: Media): Promise<void> {
		if (!store.options.upload) throw new Error(text('kino.mobile.upload_not_allowed'));
		const message = text('kino.mobile.upload_shared_confirm', { name: shared.files[0].name, title: mediaTitle(media) });
		if (!(await confirmAction(message, text('kino.mobile.upload'), false))) return;
		openMedia(media);
		await uploadShared(media);
	}

	function pick(media: Media): void {
		Utils.android.dismissSoftInput();
		if (shared.files.length) return void attempt(() => addShared(media));
		openMedia(media);
		store.searches = [media, ...store.searches.filter(other => mediaKey(other) != mediaKey(media))];
		recordSearchPick({ type: media.type, id: media.id }).catch(thrown => console.warn('Could not record a search result:', thrown));
	}

	const filterLabels = { all: text('kino.mobile.filter_all'), movie: text('kino.tab.movies'), tv: text('kino.tab.tv') };
</script>

<Overlay title={text('kino.search.label')} {onclose} {...rest}>
	<gridLayout rows="auto, auto, auto, *">
		{#if shared.files.length}
			<label row="0" margin="0 16 12 16" text={text('kino.mobile.upload_shared', { name: shared.files[0].name })} textWrap />
		{/if}
		<textField
			row="1"
			margin="0 16"
			bind:text={search}
			hint={text('kino.search.placeholder')}
			autocorrect={false}
			autocapitalizationType="none"
			returnKeyType="search"
			onloaded={focusField}
		/>
		<stackLayout row="2" orientation="horizontal" class="filters">
			{#each filters as option (option)}
				<label
					class={option == filter ? 'filter selected' : 'filter'}
					text={filterLabels[option ?? 'all']}
					ontap={() => (filter = option)}
				/>
			{/each}
		</stackLayout>

		<scrollView row="3">
			<stackLayout paddingBottom={24}>
				{#if !query && shown?.length}
					<label class="heading" text={text('page.kino.recently_searched')} />
				{/if}
				{#each shown ?? [] as media (mediaKey(media))}
					<gridLayout rows="auto, auto" columns="auto, *" class="result" ontap={() => pick(media)}>
						<Poster rowSpan="2" col="0" path={media.poster_path} size="w154" width={48} radius={6} marginRight={16} />
						<label row="0" col="1" text={mediaTitle(media)} textWrap maxLines={2} verticalAlignment="bottom" />
						<label
							row="1"
							col="1"
							class="subtle"
							text={[text(media.type == 'movie' ? 'kino.search.movie' : 'kino.search.tv'), releaseYear(mediaDate(media))]
								.filter(Boolean)
								.join(', ')}
							verticalAlignment="top"
						/>
					</gridLayout>
				{/each}
			</stackLayout>
		</scrollView>

		{#if error}
			<label row="3" class="error list-message" text={`${text('kino.search.failed')}\n${error}`} textWrap verticalAlignment="top" />
		{:else if query && !results}
			<activityIndicator row="3" busy verticalAlignment="top" marginTop={32} />
		{:else if query && !results?.length}
			<label row="3" class="subtle list-message" text={text('kino.search.no_results')} verticalAlignment="top" />
		{/if}
	</gridLayout>
</Overlay>

<style>
	.filters {
		padding: 12 16 4 16;
	}

	.filter {
		font-size: 14;
		padding: 6 14;
		margin-right: 8;
		border-radius: 16;
		border-width: 1;
		border-color: var(--border-accent-color);
	}

	.filter.selected {
		background-color: var(--bg-accent);
		color: var(--fg-strong);
	}

	.heading {
		margin: 12 16 4 16;
	}

	.result {
		padding: 6 16;
	}
</style>
