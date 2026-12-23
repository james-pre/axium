<script lang="ts">
	import type { AccountInfo } from '@axium/mobile/account';
	import AppHeader from '@axium/mobile/components/AppHeader';
	import IconButton from '@axium/mobile/components/IconButton';
	import NavigationBar from '@axium/mobile/components/NavigationBar';
	import chartSimple from '@axium/mobile/icons/chart-simple';
	import film from '@axium/mobile/icons/film';
	import house from '@axium/mobile/icons/house';
	import magnifyingGlass from '@axium/mobile/icons/magnifying-glass';
	import tv from '@axium/mobile/icons/tv';
	import { errorMessage, onBack, toast } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { onDestroy } from 'svelte';
	import EpisodeView from './EpisodeView.svelte';
	import Library from './Library.svelte';
	import MovieView from './MovieView.svelte';
	import Overview from './Overview.svelte';
	import { closeScreen, screens } from './screens.svelte';
	import Search from './Search.svelte';
	import SeasonView from './SeasonView.svelte';
	import ShowView from './ShowView.svelte';
	import Stats from './Stats.svelte';
	import { load, loadStats, stopFollowing, store } from './store.svelte';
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

	let tab = $state<Tab>('home'),
		loading = $state(false),
		error = $state<string | null>(null);

	/** Loads what the tab shows, keeping what is already there when that fails, such as offline. */
	async function refresh(): Promise<void> {
		loading = true;
		error = null;
		try {
			await (tab == 'stats' ? loadStats() : load());
		} catch (thrown) {
			error = errorMessage(thrown);
			if (store.movies) toast(error);
		} finally {
			loading = false;
		}
	}

	function selectTab(selected: Tab): void {
		tab = selected;
		if (tab == 'stats' ? !store.stats : !store.movies) void refresh();
	}

	onDestroy(stopFollowing);
	onDestroy(
		onBack(() => {
			if (store.playing) return false;
			if (screens.length) closeScreen();
			else if (tab != 'home') tab = 'home';
			else return false;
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

		{#if error && (tab == 'stats' ? !store.stats : !store.movies)}
			<stackLayout row="2" class="list-message">
				<label class="error" text={error} textWrap />
				<button class="secondary" text={text('kino.mobile.retry')} horizontalAlignment="center" marginTop={16} ontap={refresh} />
			</stackLayout>
		{:else if tab == 'stats'}
			<Stats row="2" refreshing={loading} onrefresh={refresh} />
		{:else if !store.movies || !store.shows}
			<activityIndicator row="2" busy verticalAlignment="top" marginTop={32} />
		{:else if tab == 'home'}
			<Overview row="2" refreshing={loading} onrefresh={refresh} ontab={selectTab} />
		{:else if tab == 'movies'}
			<Library row="2" items={store.movies} empty={text('page.kino.movies.empty')} refreshing={loading} onrefresh={refresh} />
		{:else}
			<Library row="2" items={store.shows} empty={text('page.kino.tv.empty')} refreshing={loading} onrefresh={refresh} />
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
