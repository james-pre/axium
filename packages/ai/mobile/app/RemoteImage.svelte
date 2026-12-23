<script lang="ts">
	import { linkedPath } from '@axium/ai/client/sandbox';
	import ProgressRing from '@axium/mobile/components/ProgressRing';
	import { errorMessage } from '@axium/mobile/ui';
	import { fetchFile } from './files';

	const {
		conversationId,
		source,
		description,
		...rest
	}: {
		conversationId: string;
		/** A URL, or a file in the conversation's sandbox */
		source: string;
		description?: string;
		[key: string]: unknown;
	} = $props();

	const file = $derived(linkedPath(source));

	let downloaded = $state<{ file: string; path: string } | null>(null),
		error = $state<string | null>(null);

	$effect(() => {
		error = null;
		if (!file) return;
		const wanted = file;
		fetchFile(conversationId, wanted)
			.then(path => wanted == file && (downloaded = { file: wanted, path }))
			.catch(thrown => wanted == file && (error = errorMessage(thrown)));
	});

	const shown = $derived(file ? (downloaded?.file == file ? downloaded.path : null) : source);
</script>

{#if error}
	<label class="subtle" text={description || error} textWrap {...rest} />
{:else if shown}
	<image src={shown} stretch="aspectFit" horizontalAlignment="left" borderRadius={8} accessibilityLabel={description} {...rest} />
{:else}
	<ProgressRing size={24} horizontalAlignment="left" {...rest} />
{/if}
