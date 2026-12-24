<!--
	@component
	A public image from the server, which is saved so it also shows offline.
-->

<script lang="ts">
	import { savedImage, saveImage } from '@axium/mobile/images';

	const { url, ...rest }: { url?: string | null; [key: string]: unknown } = $props();

	let source = $state<string | null>(null);

	$effect.pre(() => {
		source = url ? savedImage(url) : null;
		if (!url || source) return;
		let isCurrent = true;
		saveImage(url).then(
			path => isCurrent && (source = path),
			error => console.debug('Could not show an image:', error)
		);
		return () => (isCurrent = false);
	});
</script>

<image {...rest} src={source} />
