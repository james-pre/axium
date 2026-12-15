<script lang="ts">
	import Icon from '@axium/mobile/components/Icon';
	import chevronRight from '@axium/mobile/icons/chevron-right';
	import { onIntent } from '@axium/mobile/intents';
	import { text } from '@james-pre/locales';
	import { onDestroy } from 'svelte';
	import { installedApps, openApp } from './apps';

	let apps = $state.raw(installedApps());

	onDestroy(onIntent(() => (apps = installedApps())));
</script>

<stackLayout class="card">
	{#each apps as app (app.package)}
		<gridLayout rows="auto, auto" columns="*, auto" class="app" ontap={() => openApp(app)}>
			<label row="0" col="0" text={app.label} />
			<label row="1" col="0" class="subtle" text={app.package} />
			<Icon row="0" rowSpan="2" col="1" icon={chevronRight} size={16} verticalAlignment="middle" />
		</gridLayout>
	{:else}
		<label text={text('mobile.home.no_apps')} textWrap={true} />
		<label class="subtle" text={text('mobile.home.no_apps_hint')} textWrap={true} />
	{/each}
</stackLayout>

<style>
	.app {
		padding: 8 0;
	}
</style>
