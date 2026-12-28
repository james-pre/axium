<script lang="ts">
	import type { IconName } from '@axium/client/icons';
	import { iconImage } from '@axium/mobile/icons';

	const {
		i,
		size = 20,
		class: className = '',
		...rest
	}: {
		i: IconName;
		/** Width and height, in device-independent pixels */
		size?: number;
		class?: string;
		[key: string]: unknown;
	} = $props();
</script>

<image {...rest} class="Icon {className}" src={iconImage(i, size)} width={size} height={size} />
