<script lang="ts">
	import type { AccountInfo } from '@axium/mobile/account';
	import AppHeader from '@axium/mobile/components/AppHeader';
	import IconButton from '@axium/mobile/components/IconButton';
	import LoadStatus from '@axium/mobile/components/LoadStatus';
	import NavigationBar from '@axium/mobile/components/NavigationBar';
	import chartSimple from '@axium/mobile/icons/chart-simple';
	import film from '@axium/mobile/icons/film';
	import house from '@axium/mobile/icons/house';
	import magnifyingGlass from '@axium/mobile/icons/magnifying-glass';
	import tv from '@axium/mobile/icons/tv';
	import { Loader } from '@axium/mobile/loader.svelte';
	import { attempt, onBack, toast } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { onDestroy, tick } from 'svelte';
	import EpisodeView from './EpisodeView.svelte';
	import Library from './Library.svelte';
	import MovieView from './MovieView.svelte';
	import OfflineView from './OfflineView.svelte';
	import Overview from './Overview.svelte';
	import { watchTarget } from './play';
	import { closeScreen, requested, screens } from './screens.svelte';
	import Search from './Search.svelte';
	import SeasonView from './SeasonView.svelte';
	import ShowView from './ShowView.svelte';
	import Stats from './Stats.svelte';
	import { load, loadStats, openStore, stopFollowing, store } from './store.svelte';
	import { shared } from './uploads.svelte';
	import UploadStatus from './UploadStatus.svelte';

	const { account }: { account: AccountInfo } = $props();

	const tabs = ['home', 'movies', 'tv', 'stats'] as const;
	type Tab = (typeof tabs)[number];

	const tabIcons = { home: house, movies: film, tv, stats: chartSimple };

	const titles = {
		home: text('app_name.kino'),
		movies: text('kino.tab.movies'),
		tv: text('kino.tab.tv'),
		stats: text('kino.tab.stats'),
	};

	let tab = $state<Tab>('home');

	openStore(account);

	/** Loads what the tab shows, keeping what is already there when that fails, such as offline. */
	const loader = new Loader(() => (tab == 'stats' ? loadStats() : load()));

	async function refresh(): Promise<void> {
		await loader.run();
		if (loader.error && store.movies) toast(loader.error);
	}

	function selectTab(selected: Tab): void {
		tab = selected;
		if (tab == 'stats' ? !store.stats : !store.movies) void refresh();
	}

	/** Forgets shared videos when the user leaves without choosing what they are of. */
	$effect(() => {
		if (!screens.length) shared.files = [];
	});

	/** Plays what a widget asked for. */
	$effect(() => {
		const { watch } = requested;
		if (!watch) return;
		requested.watch = null;
		void attempt(async () => {
			await tick();
			await watchTarget(watch);
		});
	});

	onDestroy(stopFollowing);
	onDestroy(
		onBack(() => {
			if (tab == 'home') return false;
			tab = 'home';
			return true;
		})
	);
	void refresh();
</script>

<gridLayout class="Kino" rows="*, auto">
	<gridLayout row="0" rows="auto, auto, *" visibility={screens.length ? 'hidden' : 'visible'}>
		<AppHeader row="0" title={titles[tab]} {account}>
			<IconButton
				icon={magnifyingGlass}
				label={text('kino.search.label')}
				ontap={() => screens.push({ kind: 'search' })}
				marginRight={8}
			/>
		</AppHeader>

		<UploadStatus row="1" margin="8 16" />

		{#if loader.error && (tab == 'stats' ? !store.stats : !store.movies)}
			<LoadStatus row="2" error={loader.error} onretry={refresh} />
		{:else if tab == 'stats'}
			<Stats row="2" refreshing={loader.loading} onrefresh={refresh} />
		{:else if !store.movies || !store.shows}
			<LoadStatus row="2" error={null} />
		{:else if tab == 'home'}
			<Overview row="2" refreshing={loader.loading} onrefresh={refresh} ontab={selectTab} />
		{:else if tab == 'movies'}
			<Library row="2" items={store.movies} empty={text('page.kino.movies.empty')} refreshing={loader.loading} onrefresh={refresh} />
		{:else}
			<Library row="2" items={store.shows} empty={text('page.kino.tv.empty')} refreshing={loader.loading} onrefresh={refresh} />
		{/if}
	</gridLayout>

	<NavigationBar
		row="1"
		destinations={tabs.map(id => ({ id, icon: tabIcons[id], label: text(`kino.tab.${id}`) }))}
		selected={tab}
		onselect={selectTab}
		visibility={screens.length ? 'hidden' : 'visible'}
	/>

	{#each screens as screen (screen)}
		{const visibility = $derived(screen == screens.at(-1) ? 'visible' : 'hidden')}
		{#if screen.kind == 'search'}
			<Search rowSpan="2" {visibility} onclose={closeScreen} />
		{:else if screen.kind == 'offline'}
			<OfflineView rowSpan="2" {visibility} onclose={closeScreen} />
		{:else if screen.kind == 'movie'}
			<MovieView rowSpan="2" {visibility} id={screen.id} onclose={closeScreen} />
		{:else if screen.kind == 'show'}
			<ShowView rowSpan="2" {visibility} id={screen.id} onclose={closeScreen} />
		{:else if screen.kind == 'season'}
			<SeasonView rowSpan="2" {visibility} id={screen.id} number={screen.season} onclose={closeScreen} />
		{:else}
			<EpisodeView rowSpan="2" {visibility} id={screen.id} season={screen.season} number={screen.episode} onclose={closeScreen} />
		{/if}
	{/each}
</gridLayout>
