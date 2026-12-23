<script lang="ts">
	import { isResumable } from '@axium/kino/client';
	import { viewProgress, type KinoProgress } from '@axium/kino/common';
	import Icon from '@axium/mobile/components/Icon';
	import ProgressBar from '@axium/mobile/components/ProgressBar';
	import play from '@axium/mobile/icons/play';
	import { attempt } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { AccessibilityRole } from '@nativescript/core';

	const {
		progress,
		detail,
		ontap,
	}: {
		progress?: Partial<KinoProgress> | null;
		/** What will play, when that isn't what the screen is about */
		detail?: string;
		ontap(): unknown;
	} = $props();

	const fraction = $derived(viewProgress(progress));
</script>

<gridLayout
	rows="auto"
	columns="auto, *"
	class="WatchButton"
	accessible
	accessibilityRole={AccessibilityRole.Button}
	ontap={() => attempt(ontap)}
>
	<Icon col="0" icon={play} size={20} class="accent" verticalAlignment="middle" marginRight={16} />
	<stackLayout col="1" verticalAlignment="middle">
		<label class="label" text={text(isResumable(progress) ? 'kino.resume' : 'kino.watch')} />
		{#if detail}
			<label class="subtle" text={detail} maxLines={1} />
		{/if}
		{#if fraction}
			<ProgressBar value={fraction} marginTop={6} />
		{/if}
	</stackLayout>
</gridLayout>

<style>
	.WatchButton {
		margin: 16 16 0 16;
		padding: 14 20;
		border-radius: 12;
		border-width: 1;
		border-color: var(--border-accent-color);
		background-color: var(--bg-alt);
	}

	.label {
		font-weight: bold;
		color: var(--fg-strong);
	}
</style>
