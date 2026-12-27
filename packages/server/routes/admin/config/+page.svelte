<script lang="ts">
	import { text } from '@axium/client';
	import { ZodForm } from '@axium/client/components';
	import type { FieldChange } from '@axium/client/forms';
	import { fetchAPI } from '@axium/client/requests';
	import { elevate } from '@axium/client/user';
	import { setGlobalFeatures } from '@axium/client/web';
	import { ServerConfig } from '@axium/server/config_schema';
	import * as locales from '@james-pre/locales';
	import * as z from 'zod';

	const { data } = $props();

	let info = $derived(data.info);

	/** Plugins and features have their own ways to be changed */
	const schema = ServerConfig.omit({ plugins: true, features: true });

	async function save(_: unknown, changes: FieldChange[]) {
		if (changes.some(change => change.danger)) await elevate(data.session!.userId);
		info = await fetchAPI('PATCH', 'admin/config', {
			changes: Object.fromEntries(changes.map(({ path, value }) => [path, value ?? null])),
		});
	}

	let features = $derived(Object.fromEntries(data.features.map(({ id, value }) => [id, value])));

	const featuresSchema = $derived(
		z.object(Object.fromEntries(data.features.map(({ id, experimental }) => [id, z.boolean().register(locales.zod, { experimental })])))
	);

	async function saveFeatures(_: unknown, changes: FieldChange[]) {
		await elevate(data.session!.userId);
		features = await setGlobalFeatures(Object.fromEntries(changes.map(({ path, value }) => [path, value as boolean])));
	}
</script>

<svelte:head>
	<title>{text('page.admin.config.title')}</title>
</svelte:head>

<h2 class="sidebar-theme-alt">{text('page.admin.config.heading')}</h2>

<p class="danger">{text('page.admin.config.danger_notice')}</p>

<ZodForm
	manual
	rootValue={info.config}
	idPrefix="config"
	{schema}
	localeInfo={locales.zod.get(ServerConfig)}
	secrets={info.secrets}
	updateValue={save}
/>

<h2 id="features">{text('page.admin.config.features')}</h2>

<ZodForm
	manual
	rootValue={features}
	idPrefix="features"
	schema={featuresSchema}
	localeInfo={{ prefix: 'feature' }}
	updateValue={saveFeatures}
/>

<h2 id="files">{text('page.admin.config.loaded_files')}</h2>

{#each Object.entries(info.files) as [path, config]}
	<details>
		<summary>{path}</summary>
		<pre id={path}>{JSON.stringify(config, null, 4)}</pre>
	</details>
{/each}

<style>
	summary {
		cursor: pointer;
		padding: 1em 0;
		font-size: large;
	}
</style>
