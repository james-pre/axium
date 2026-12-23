<!--
	@component
	Shown in place of content that isn't available yet, with what went wrong if loading it failed.
-->

<script lang="ts">
	import { attempt } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';

	const { error, onretry, ...rest }: { error: string | null; onretry?(): unknown; [key: string]: unknown } = $props();
</script>

{#if error}
	<stackLayout class="list-message" verticalAlignment="top" {...rest}>
		<label class="error" text={error} textWrap />
		{#if onretry}
			<button
				class="secondary"
				text={text('mobile.gate.try_again')}
				horizontalAlignment="center"
				marginTop={16}
				ontap={() => attempt(onretry)}
			/>
		{/if}
	</stackLayout>
{:else}
	<activityIndicator busy verticalAlignment="top" marginTop={32} {...rest} />
{/if}
