<script lang="ts">
	import Icon from '@axium/mobile/components/Icon';
	import chevronRight from '@axium/mobile/icons/chevron-right';
	import type { Snippet } from 'svelte';

	const { title, onmore, children }: { title: string; /** Opens the full list */ onmore?(): void; children: Snippet } = $props();
</script>

<stackLayout class="Carousel">
	<gridLayout rows="auto" columns="auto, auto, *" class="carousel-heading" ontap={() => onmore?.()}>
		<label col="0" class="carousel-title" text={title} />
		{#if onmore}
			<Icon col="1" icon={chevronRight} size={13} class="accent" verticalAlignment="middle" marginLeft={8} />
		{/if}
	</gridLayout>
	<scrollView orientation="horizontal" scrollBarIndicatorVisible={false}>
		<stackLayout orientation="horizontal" class="cards">
			{@render children()}
		</stackLayout>
	</scrollView>
</stackLayout>

<style>
	.Carousel {
		margin-bottom: 12;
	}

	.carousel-heading {
		padding: 8 20;
	}

	.carousel-title {
		font-size: 17;
		font-weight: bold;
		color: var(--fg-strong);
	}

	.cards {
		padding: 0 8 0 20;
	}
</style>
