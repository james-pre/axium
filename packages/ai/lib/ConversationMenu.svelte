<script lang="ts">
	import { text } from '@axium/client';
	import type { SyncStore } from '@axium/client/sync';
	import { Icon, Popover } from '@axium/client/components';
	import { deleteConversation, excludeFromMemory } from './actions.js';

	const {
		sync,
		id,
		tainted = false,
		onrename,
		showToggle = 'hover',
	}: {
		sync: SyncStore;
		id: string;
		/** Whether the conversation is already left out of memory updates */
		tainted?: boolean;
		onrename(): void;
		showToggle?: 'hover' | 'always';
	} = $props();
</script>

<Popover {showToggle}>
	<button class="reset menu-item" onclick={onrename}>
		<Icon i="pen" />
		<span>{text('generic.rename')}</span>
	</button>
	{#if !tainted}
		<button class="reset menu-item" onclick={() => excludeFromMemory(sync, id)}>
			<Icon i="eye-slash" />
			<span>{text('ai.exclude_memory')}</span>
		</button>
	{/if}
	<button class="reset menu-item" onclick={() => deleteConversation(sync, id)}>
		<Icon i="trash" />
		<span>{text('generic.delete')}</span>
	</button>
</Popover>
