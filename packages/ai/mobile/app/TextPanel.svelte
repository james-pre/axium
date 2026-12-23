<!--
	@component
	A message's text, for copying parts of it.
-->

<script lang="ts">
	import type { Message } from '@axium/ai/common';
	import IconButton from '@axium/mobile/components/IconButton';
	import Overlay from '@axium/mobile/components/Overlay';
	import copy from '@axium/mobile/icons/copy';
	import { copyText } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import type { EventData, TextView } from '@nativescript/core';
	import { onDestroy } from 'svelte';
	import { closeOnBack } from './screens.svelte';

	const { message, onclose, ...rest }: { message: Message; onclose(): void; [key: string]: unknown } = $props();

	const shown = $derived(message.content || message.reasoning || '');

	function makeSelectable(event: EventData): void {
		((event.object as TextView).android as android.widget.TextView).setTextIsSelectable(true);
	}

	onDestroy(closeOnBack(() => onclose()));
</script>

<Overlay title={text('ai.mobile.select_text')} {onclose} {...rest}>
	{#snippet actions()}
		<IconButton icon={copy} label={text('mobile.forms.copy')} ontap={() => copyText(shown)} />
	{/snippet}
	<textView class="plain text" text={shown} editable={false} onloaded={makeSelectable} />
</Overlay>

<style>
	.text {
		padding: 4 20 20 20;
	}
</style>
