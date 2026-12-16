<script lang="ts">
	import Icon from '@axium/mobile/components/Icon';
	import chevronRight from '@axium/mobile/icons/chevron-right';
	import plus from '@axium/mobile/icons/plus';
	import { onIntent } from '@axium/mobile/intents';
	import { attempt } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { Application } from '@nativescript/core';
	import { onDestroy } from 'svelte';
	import { addToObtainium, hasObtainium, pluginApps, openApp } from './apps';

	const { debug }: { debug: boolean } = $props();

	let apps = $state.raw(pluginApps()),
		obtainium = $state(hasObtainium());

	const shown = $derived(apps.filter(app => app.version || obtainium));

	function refresh(): void {
		apps = pluginApps();
		obtainium = hasObtainium();
	}

	onDestroy(onIntent(refresh));
	Application.on(Application.resumeEvent, refresh);
	onDestroy(() => Application.off(Application.resumeEvent, refresh));
</script>

<stackLayout class="card">
	{#each shown as app (app.package)}
		<gridLayout
			rows="auto, auto"
			columns="auto, *, auto"
			class="app"
			ontap={() => attempt(() => (app.version ? openApp(app) : addToObtainium(app)))}
		>
			<label row="0" col="0" text={app.name} />
			{#if debug && app.version}
				<label row="0" col="1" class="version" verticalAlignment="bottom">
					<formattedString>
						<span class="prefix" text="v" />
						<span text={app.version} />
					</formattedString>
				</label>
			{/if}
			<label row="1" col="0" colSpan="2" class="subtle" text={debug ? app.package : app.description} textWrap={true} />
			<Icon row="0" rowSpan="2" col="2" icon={app.version ? chevronRight : plus} size={16} verticalAlignment="middle" />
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

	.version {
		margin-left: 8;
		font-family: monospace;
		font-size: 14;
		opacity: 0.8;
	}

	.version .prefix {
		color: var(--fg-disabled);
	}
</style>
