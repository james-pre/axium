<script lang="ts">
	import { userPicture } from '@axium/mobile/pictures';
	import Picture from './Picture.svelte';

	const {
		user,
		...rest
	}: {
		user: { id: string; name: string };
		/** The diameter, in device-independent pixels */
		size?: number;
		/** Changing this loads the picture again */
		version?: number;
		[key: string]: unknown;
	} = $props();
</script>

<Picture route={userPicture(user.id)} name={user.name} {...rest} />
