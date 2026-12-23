<!--
	@component
	A poster with a title and details under it, which links to `href`.
-->

<script lang="ts">
	import { ProgressBar } from '@axium/client/components';
	import Poster from './Poster.svelte';

	const {
		href,
		title,
		poster,
		progress,
		details,
		failed,
	}: {
		href: string;
		title: string;
		poster?: string | null;
		/** From 0 to 1, or `null` while that isn't known. There is no progress bar without this. */
		progress?: number | null;
		details?: string;
		/** Shows the details as an error */
		failed?: boolean;
	} = $props();
</script>

<a class="MediaCard" {href}>
	<Poster path={poster} type="poster" size="w342" alt={title} />
	{#if progress !== undefined}
		<ProgressBar value={progress} />
	{/if}
	<span class="title">{title}</span>
	{#if details}
		<span class={['subtle', 'detail', failed && 'error']}>{details}</span>
	{/if}
</a>

<style>
	.MediaCard {
		display: flex;
		flex-direction: column;
		gap: 0.25em;
		text-decoration: none;
		color: inherit;

		&:hover .title {
			color: var(--fg-strong);
		}
	}

	.title {
		text-wrap: balance;
		line-height: 1.2;
	}

	.detail {
		font-size: 0.85em;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.error {
		color: var(--fg-error);
	}
</style>
