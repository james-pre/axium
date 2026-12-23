<script lang="ts">
	import type { Cue } from '@axium/kino/client';
	import type { View } from '@nativescript/core';

	const { cues, raised }: { cues: Cue[]; /** Leaves room for the player's controls */ raised: boolean } = $props();

	/** In device-independent pixels */
	let height = $state(0);

	const fontSize = $derived(Math.max(9, Math.round(height * 0.05)));
	const margin = $derived(raised ? 84 : Math.round(height * 0.05));
</script>

{#snippet lines(shown: Cue[], position: 'top' | 'bottom')}
	<stackLayout verticalAlignment={position} marginTop={margin} marginBottom={margin}>
		{#each shown as cue}
			<label
				class="caption"
				text={cue.text}
				textWrap
				textAlignment="center"
				horizontalAlignment="center"
				{fontSize}
				fontStyle={cue.italic ? 'italic' : 'normal'}
			/>
		{/each}
	</stackLayout>
{/snippet}

<gridLayout isUserInteractionEnabled={false} onlayoutChanged={event => (height = (event.object as View).getActualSize().height)}>
	{@render lines(
		cues.filter(({ top }) => top),
		'top'
	)}
	{@render lines(
		cues.filter(({ top }) => !top),
		'bottom'
	)}
</gridLayout>

<style>
	.caption {
		padding: 2 8;
		border-radius: 4;
		color: white;
		background-color: rgba(0, 0, 0, 0.65);
	}
</style>
