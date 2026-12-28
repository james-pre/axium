<script lang="ts">
	import { text } from '@axium/client';
	import { Boundary, NumberBar } from '@axium/client/components';
	import { getUserStats } from '@axium/storage/client';
	import type { UserStorageInfo } from '@axium/storage/common';

	const { userId, info }: { userId?: string; info?: UserStorageInfo } = $props();
</script>

{#if !info && !userId}
	<p>{text('storage.Usage.login_prompt')}</p>
{:else}
	<Boundary error="storage.Usage.error" inline>
		{const usage = info || (await getUserStats(userId!))}
		<p>
			<a href="/files/usage">
				<NumberBar
					max={!!usage.limits.user_size && Number(usage.limits.user_size)}
					value={Number(usage.used)}
					text="{usage.used.toLocaleString()} {!usage.limits.user_size ? '' : '/ ' + usage.limits.user_size.toLocaleString()}"
				/>
			</a>
		</p>
	</Boundary>
{/if}
