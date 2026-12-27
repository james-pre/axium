<script lang="ts">
	import { text } from '@axium/client';
	import { Icon, Version } from '@axium/client/components';
	import { fetchPackageMetadata } from '@axium/core/packages';
	import { _throw } from 'utilium';

	const { data } = $props();
</script>

<svelte:head>
	<title>{text('page.admin.plugins.title')}</title>
</svelte:head>

<h2 class="sidebar-theme-alt">{text('page.admin.plugins.heading')}</h2>

{#each data.plugins as plugin}
	<a class="plugin" href="/admin/plugins/{plugin.name}">
		<div>
			<h3>
				{plugin.name}<Version
					v={plugin.version}
					latest={plugin.update_checks ? fetchPackageMetadata(plugin.name).then(p => p?._latest || _throw(null)) : null}
				/>
			</h3>
			{#if plugin.description}<p>{plugin.description}</p>{/if}
			{#if plugin.author}<p class="subtle">{plugin.author}</p>{/if}
		</div>
		<Icon i="chevron-right" />
	</a>
{:else}
	<i>{text('page.admin.plugins.none')}</i>
{/each}

<style>
	.plugin {
		display: grid;
		grid-template-columns: 1fr auto;
		align-items: center;
		gap: 1em;
		border-radius: 1em;
		padding: 1em;
		background-color: var(--bg-menu);
		margin-bottom: 1em;
		color: inherit;
		text-decoration: none;

		&:hover {
			background-color: var(--bg-accent);
		}

		h3,
		p {
			margin: 0;
		}

		p {
			margin-top: 0.5em;
		}
	}
</style>
