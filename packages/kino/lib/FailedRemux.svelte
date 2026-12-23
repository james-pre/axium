<script lang="ts">
	import { text } from '@axium/client';
	import { Icon } from '@axium/client/components';
	import { toast } from '@axium/client/toast';
	import { getFailedRemux, retryRemux } from '@axium/kino/client';
	import type { KinoFailedRemux, KinoMediaTarget } from '@axium/kino/common';

	const { target }: { target: KinoMediaTarget } = $props();

	let failed = $state<KinoFailedRemux>();

	$effect(() => {
		getFailedRemux(target).then(
			found => (failed = found),
			error => toast('error', error)
		);
	});

	async function retry() {
		try {
			await retryRemux(target);
			failed = undefined;
			void toast('success', text('kino.remux_failed.retrying'));
		} catch (error) {
			void toast('error', error);
		}
	}
</script>

{#if failed}
	<div class="FailedRemux icon-text" title={failed.error}>
		<Icon i="triangle-exclamation" />
		<span>{text('kino.remux_failed.message')}</span>
		<button onclick={retry}>{text('kino.remux_failed.retry')}</button>
	</div>
{/if}

<style>
	.FailedRemux {
		flex: 1 0 100%;
	}
</style>
