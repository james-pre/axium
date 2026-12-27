<script lang="ts">
	import { text } from '@axium/client';
	import { Icon, Version, ZodForm } from '@axium/client/components';
	import type { FieldChange } from '@axium/client/forms';
	import { fetchAPI } from '@axium/client/requests';
	import { elevate } from '@axium/client/user';
	import { serverConfigs } from '@axium/core';
	import { fetchPackageMetadata } from '@axium/core/packages';
	import { _throw } from 'utilium';

	const { data } = $props();

	let plugin = $derived(data.plugin);

	const schema = $derived(serverConfigs.get(plugin.name));

	async function save(config: Record<string, any>, changes: FieldChange[]) {
		if (changes.some(change => change.danger)) await elevate(data.session!.userId);
		plugin = await fetchAPI('POST', 'admin/plugins', { plugin: plugin.name, config });
	}
</script>

<svelte:head>
	<title>{text('page.admin.plugins.plugin_title', { name: plugin.name })}</title>
</svelte:head>

<a href="/admin/plugins">
	<button class="icon-text">
		<Icon i="up-left" />
		{text('page.admin.plugins.back')}
	</button>
</a>

<h2 class="sidebar-theme-alt">
	{plugin.name}<Version
		v={plugin.version}
		latest={plugin.update_checks ? fetchPackageMetadata(plugin.name).then(p => p?._latest || _throw(null)) : null}
	/>
</h2>

{#if plugin.description}<p>{plugin.description}</p>{/if}

<dl>
	{#if plugin.author}
		<dt>{text('page.admin.plugins.author')}</dt>
		<dd>{plugin.author}</dd>
	{/if}

	<dt>{text('page.admin.plugins.loaded_from')}</dt>
	<dd class="path">{plugin.path}</dd>

	<dt>{text('page.admin.plugins.loaded_by')}</dt>
	<dd class="path"><a href="/admin/config#{plugin.loadedBy}">{plugin.loadedBy}</a></dd>

	<dt>{text('page.admin.plugins.provided_apps')}</dt>
	<dd>
		{#each plugin.apps as app, i}
			{i ? ', ' : ''}<a href="/{app.id}">{app.name}</a>
		{:else}
			<i>{text('generic.none')}</i>
		{/each}
	</dd>
</dl>

{#if schema && plugin.config}
	<h3>{text('page.admin.plugins.configuration')}</h3>
	<ZodForm manual rootValue={plugin.config} idPrefix={plugin.name} {schema} secrets={plugin.secrets} sort updateValue={save} />
{/if}

<style>
	dl {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 0.75em 2em;
	}

	dt {
		font-weight: bold;
	}

	dd {
		margin: 0;
		min-width: 0;
		overflow-wrap: anywhere;

		a {
			text-decoration: underline;
		}
	}

	.path {
		font-family: monospace;
	}
</style>
