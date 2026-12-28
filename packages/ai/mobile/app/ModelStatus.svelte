<script lang="ts">
	import type { Model } from '@axium/ai/common';
	import ProgressBar from '@axium/mobile/components/ProgressBar';
	import { text } from '@james-pre/locales';

	const { model, ...rest }: { model: Model; [key: string]: unknown } = $props();

	const isDownload = $derived(model.status == 'downloading' || model.status == 'incomplete');
	const fraction = $derived(model.progress?.total.bytes ? Number(model.progress.done) / Number(model.progress.total) : null);
	const hasFailed = $derived(!!model.failed && model.status == 'unloaded');
</script>

<stackLayout {...rest}>
	<gridLayout columns="auto, *, auto">
		<label
			col="0"
			class={hasFailed ? 'error status' : model.status == 'loaded' ? 'status loaded' : 'subtle status'}
			text={text(hasFailed ? 'ai.load_failed' : `ai.status.${model.status}`)}
		/>
		<label
			col="2"
			class="subtle status"
			text={isDownload && model.progress?.total
				? `${model.progress.done.toLocaleString()} / ${model.progress.total.toLocaleString()}`
				: model.size.toLocaleString()}
		/>
	</gridLayout>
	{#if isDownload}
		<ProgressBar value={model.status == 'downloading' ? fraction : (fraction ?? 0)} marginTop={6} />
	{/if}
</stackLayout>

<style>
	.status {
		font-size: 14;
	}

	.loaded {
		color: var(--fg-accent);
	}
</style>
