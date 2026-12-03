<script lang="ts" module>
	export interface TabLike<T = {}> {
		readonly href: string;
		readonly name?: string;
		readonly icon: string;
		readonly active: boolean;
		/** If set, this tab should *only* be shown on mobile */
		readonly mobile?: boolean;
		readonly extra?: T;
	}

	export interface Tab<T = {}> extends TabLike<T> {
		readonly name: string;
		readonly mobile?: false;
	}

	export interface MobileTab<T = {}> extends TabLike<T> {
		readonly mobile: true;
	}
</script>

<script lang="ts" generics="T extends {}">
	import type { Snippet } from 'svelte';
	import Icon from './Icon.svelte';

	type SidebarSnippet = Snippet<[extra?: T]>;

	type Props<T extends {}> = {
		children: SidebarSnippet;
		tabs: readonly (Tab<T> | MobileTab<T>)[];
		top?: SidebarSnippet;
		bottom?: SidebarSnippet;
	};

	let { children, tabs, top, bottom }: Props<T> = $props();

	const active = $derived(tabs.find(t => t.active));
</script>

<div class="sidebar-container">
	<div class="sidebar">
		{@render top?.(active?.extra)}

		{#each tabs as tab}
			<a href={tab.href} class={['item', 'icon-text', tab.active && 'active', tab.mobile && 'mobile-only']}>
				<Icon i={tab.icon} />
				{#if !tab.mobile}<span class="sidebar-text">{tab.name}</span>{/if}
			</a>
		{/each}

		{#if bottom}
			<div class="sidebar-bottom">
				{@render bottom(active?.extra)}
			</div>
		{/if}
	</div>

	<div class="sidebar-content">
		{@render children(active?.extra)}
	</div>
</div>

<style>
	.sidebar-container {
		display: grid;
		grid-template-columns: 15em 1fr;
		height: calc(100dvh - var(--top-bar-height, 0px));

		@media (width < 700px) {
			grid-template-columns: 1fr;
			height: auto;
		}
	}

	.sidebar {
		grid-column: 1;
		width: 100%;
		display: inline-flex;
		flex-direction: column;
		gap: 0.5em;
		padding: 0 1em 1em 0;
		border-radius: 0 1em 1em 0;

		@media (width < 700px) {
			position: fixed;
			grid-column: unset;
			inset: auto 0 0;
			border-radius: 1em;
			display: flex;
			flex-direction: row;
			justify-content: space-around;
			gap: 1em;
			background-color: var(--bg-alt);
			padding: 0.5em;
			z-index: 6;

			.sidebar-text {
				display: none;
			}
		}

		.item {
			padding: 0.5em 1em;
			border-radius: 0.25em 1em 1em 0.25em;

			@media (width < 700px) {
				padding: 0.3em 0.5em;
				flex: 1 1 0;
				border-radius: 1em;
				padding: 1em;
				justify-content: center;
			}
		}

		.item:hover {
			background-color: var(--bg-alt);
			cursor: pointer;
		}

		.item.active {
			background-color: var(--bg-strong);
		}
	}

	.sidebar-content {
		grid-column: 2;
		padding: 0 1em 1em;
		min-width: 0;
		overflow-x: clip;
		overflow-y: auto;

		@media (width < 700px) {
			padding: 1em 1em 5em;
			grid-column: 1;
			overflow-y: visible;
		}
	}

	.sidebar-bottom {
		margin-top: auto;
		margin-left: 1em;

		@media (width < 700px) {
			display: none;
		}
	}

	:global(:has(.sidebar-theme-alt)) .sidebar {
		background-color: var(--bg-alt);
	}

	@media (width >= 700px) {
		:not(:has(.sidebar-theme-alt)) .sidebar-content {
			border-radius: 1em;
			background-color: var(--bg-menu);
			margin: 0 1em 1em 0;
		}
	}
</style>
