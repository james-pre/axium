<script lang="ts">
	import { onIntent } from '@axium/mobile/intents';
	import { text } from '@james-pre/locales';
	import { onDestroy } from 'svelte';
	import { installedApps, openApp } from './apps';

	let apps = $state.raw(installedApps());

	onDestroy(onIntent(() => (apps = installedApps())));
</script>

<stackLayout class="card">
	{#each apps as app (app.package)}
		<stackLayout class="app" ontap={() => openApp(app)}>
			<label text={app.label} />
			<label class="subtle" text={app.package} />
		</stackLayout>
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
