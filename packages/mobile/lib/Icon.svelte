<script lang="ts">
	import { iconImage, type IconData } from '@axium/mobile/icons';

	const {
		icon,
		size = 20,
		class: className = '',
		...rest
	}: {
		icon: IconData;
		/** Width and height, in device-independent pixels */
		size?: number;
		class?: string;
		[key: string]: unknown;
	} = $props();
</script>

<image {...rest} class="Icon {className}" src={iconImage(icon, size)} width={size} height={size} />
