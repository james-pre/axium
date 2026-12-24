<script lang="ts">
	import { Conversation } from '@axium/ai/components';
	import { text } from '@axium/client';
	import { syncedObjects } from '@axium/client/reactive';

	const { data } = $props();

	const conversations = syncedObjects(data.sync, 'ai_conversations');
	const title = $derived(conversations.current.find(({ id }) => id == data.conversation.id)?.title ?? data.conversation.title);
</script>

<svelte:head>
	<title>{text('ai.conversation_title', { title: title || text('ai.untitled') })}</title>
</svelte:head>

{#key data.conversation.id}
	<Conversation
		conversation={data.conversation}
		sync={data.sync}
		models={data.models}
		{title}
		ctrlEnter={data.preferences.ctrl_enter}
		sandbox={data.sandbox}
		admin={!!data.session.user.isAdmin}
	/>
{/key}
