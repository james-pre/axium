<script lang="ts">
	import { getFailedRemux, retryRemux } from '@axium/kino/client';
	import type { KinoFailedRemux, KinoMediaTarget } from '@axium/kino/common';
	import { attempt, toast } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';

	const { target }: { target: KinoMediaTarget } = $props();

	let failed = $state<KinoFailedRemux>();

	$effect(() => {
		getFailedRemux(target).then(
			found => (failed = found),
			error => console.warn('Could not check for a failed remux:', error)
		);
	});

	async function retry(): Promise<void> {
		await retryRemux(target);
		failed = undefined;
		toast(text('kino.remux_failed.retrying'));
	}
</script>

{#if failed}
	<stackLayout class="FailedRemux">
		<label text={text('kino.remux_failed.message')} textWrap />
		<button
			class="secondary"
			text={text('kino.remux_failed.retry')}
			horizontalAlignment="left"
			marginTop={8}
			ontap={() => attempt(retry)}
		/>
	</stackLayout>
{/if}

<style>
	.FailedRemux {
		margin: 12 20 0 20;
	}
</style>
