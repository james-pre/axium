<!--
	@component
	A text field whose label moves above the text once there is some.
-->

<script lang="ts">
	import type { EventData } from '@nativescript/core';

	let {
		value = $bindable(),
		label,
		keyboardType,
		autocapitalizationType = keyboardType ? 'none' : 'sentences',
		onloaded,
		onblur,
		...rest
	}: {
		value?: string | null;
		label: string;
		keyboardType?: 'phone' | 'email' | 'url';
		autocapitalizationType?: 'none' | 'words' | 'sentences' | 'allcharacters';
		onloaded?(event: EventData): void;
		onblur?(): unknown;
		[key: string]: unknown;
	} = $props();
</script>

<gridLayout rows="auto" class="Field" {...rest}>
	<textField
		class={value ? 'filled' : ''}
		text={value ?? ''}
		ontextChange={event => event.value != (value ?? '') && (value = event.value)}
		hint={label}
		{keyboardType}
		{autocapitalizationType}
		autocorrect={!keyboardType}
		{onloaded}
		{onblur}
	/>
	<label class="Field-label" text={label} visibility={value ? 'visible' : 'hidden'} isUserInteractionEnabled={false} />
</gridLayout>

<style>
	.Field {
		margin-bottom: 8;
	}

	TextField {
		height: 54;
		padding: 0 16;
	}

	TextField.filled {
		padding: 16 16 0 16;
	}

	.Field-label {
		font-size: 12;
		opacity: 0.69;
		margin: 7 16 0 16;
		vertical-align: top;
	}
</style>
