<script lang="ts">
	import { text } from '@axium/client';
	import { Icon, Popover } from '@axium/client/components';
	import { deleteConversation, excludeFromMemory } from './actions.js';

	const {
		id,
		tainted = false,
		onrename,
		showToggle = 'hover',
	}: {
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
		<button class="reset menu-item" onclick={() => excludeFromMemory(id)}>
			<Icon i="eye-slash" />
			<span>{text('ai.exclude_memory')}</span>
		</button>
	{/if}
	<button class="reset menu-item" onclick={() => deleteConversation(id)}>
		<Icon i="trash" />
		<span>{text('generic.delete')}</span>
	</button>
</Popover>
