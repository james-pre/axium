<script lang="ts">
	import type { Phase } from '@axium/ai/client/voice';
	import Icon from '@axium/mobile/components/Icon';
	import type { IconData } from '@axium/mobile/icons';
	import ellipsis from '@axium/mobile/icons/ellipsis';
	import microphone from '@axium/mobile/icons/microphone';
	import volume from '@axium/mobile/icons/volume-high';
	import waveform from '@axium/mobile/icons/waveform-lines';
	import { onBack } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { AccessibilityRole } from '@nativescript/core';
	import { onDestroy } from 'svelte';
	import voice from './voice.svelte';

	const {
		generating,
		onstop,
	}: {
		generating: boolean;
		/** Stops the response being generated */
		onstop(): void;
	} = $props();

	const { conversation } = voice.state;

	const icons: Record<Phase, IconData> = {
		idle: microphone,
		listening: waveform,
		transcribing: ellipsis,
		responding: ellipsis,
		speaking: volume,
	};

	function press(): void {
		const isInterrupting = conversation.phase == 'responding' || conversation.phase == 'speaking';
		if (isInterrupting && generating) onstop();
		voice.toggle();
	}

	onDestroy(
		onBack(() => {
			voice.endConversation();
			return true;
		})
	);
	onDestroy(() => voice.endConversation());
</script>

<stackLayout class="VoiceMode">
	<gridLayout width={112} height={112} horizontalAlignment="center">
		<stackLayout
			class="level"
			width={80}
			height={80}
			scaleX={1 + conversation.level * 0.4}
			scaleY={1 + conversation.level * 0.4}
			horizontalAlignment="center"
			verticalAlignment="middle"
		/>
		<gridLayout
			class={conversation.phase == 'idle' ? 'talk' : 'talk active'}
			width={80}
			height={80}
			horizontalAlignment="center"
			verticalAlignment="middle"
			accessible
			accessibilityRole={AccessibilityRole.Button}
			accessibilityLabel={text(`ai.voice.action.${conversation.phase}`)}
			ontap={press}
		>
			<Icon icon={icons[conversation.phase]} size={30} horizontalAlignment="center" verticalAlignment="middle" />
		</gridLayout>
	</gridLayout>
	<label
		class={conversation.error ? 'error status' : 'status'}
		text={conversation.error ?? text(`ai.voice.phase.${conversation.phase}`)}
		textWrap
		horizontalAlignment="center"
	/>
	<button class="secondary end" text={text('ai.voice.end')} horizontalAlignment="center" ontap={() => voice.endConversation()} />
</stackLayout>

<style>
	.VoiceMode {
		padding: 12;
	}

	.level {
		border-radius: 40;
		background-color: var(--bg-accent);
		opacity: 0.5;
	}

	.talk {
		border-radius: 40;
		background-color: var(--bg-alt);
	}

	.talk.active {
		background-color: var(--bg-accent);
	}

	.status {
		margin: 8 0 16 0;
		text-align: center;
	}

	.end {
		padding: 8 24;
	}
</style>
