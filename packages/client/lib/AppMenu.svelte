<script lang="ts">
	import type { IconName } from '@axium/client/icons';
	import { text } from '@axium/client/locales';
	import { apps } from '@axium/core/apps';
	import feature from '@axium/core/features';
	import Icon from './Icon.svelte';
	import Popover from './Popover.svelte';
</script>

<Popover class="mobile-top">
	{#snippet toggle()}
		<button class="AppMenu reset" aria-label={text('AppMenu.label')}>
			<Icon i="grid" --size="1.5em" />
		</button>
	{/snippet}

	<div class={['AppList', feature('app-list-is-grid') && 'grid']}>
		{#each apps.values() as app}
			<a class="menu-item" href="/{app.id}">
				{#if app.image}
					<img src={app.image} alt={app.name} />
				{:else if app.icon}
					<Icon i={app.icon as IconName} --size="1.5em" />
				{:else}
					<Icon i="image-slash" --size="1.5em" />
				{/if}
				<span>{text('app_name.' + app.id, { $default: app.name || '(unknown)' })}</span>
			</a>
		{:else}
			<i>{text('AppMenu.none')}</i>
		{/each}
	</div>
</Popover>

<style>
	.AppMenu {
		display: inline-flex;
	}

	.AppList {
		display: flex;
		flex-direction: column;
		gap: 0.1em;

		img {
			width: 1.5em;
			height: 1.5em;
		}

		&.grid {
			display: grid;
			grid-template-columns: repeat(3, 6.5em);
			gap: 0.25em;

			.menu-item {
				flex-direction: column;
				justify-content: center;
				gap: 0.5em;
				padding: 0.75em 0.25em;
				text-align: center;
				font-size: 0.9em;

				:global(.Icon) {
					--size: 2em;
				}
			}

			img {
				width: 2em;
				height: 2em;
			}

			@media (width < 700px) {
				grid-template-columns: repeat(3, 1fr);
			}
		}
	}
</style>
