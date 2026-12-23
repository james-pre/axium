<script lang="ts">
	import type { Conversation } from '@axium/ai/common';
	import { attempt, showMenu } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { Template } from '@nativescript-community/svelte-native/components';
	import { Utils, type ListView } from '@nativescript/core';
	import { conversationActions } from './conversationMenu';
	import RunningTimers from './RunningTimers.svelte';
	import { openScreen } from './screens.svelte';
	import { store } from './store.svelte';

	const {
		refreshing,
		error,
		onrefresh,
	}: {
		refreshing: boolean;
		error: string | null;
		onrefresh(): void;
	} = $props();

	let search = $state('');

	const query = $derived(search.trim().toLowerCase());
	const shown = $derived(query ? store.conversations.filter(({ title }) => title.toLowerCase().includes(query)) : store.conversations);

	type Entry = { heading: string } | Conversation;

	function dayOf(date: Date): Temporal.PlainDate {
		return Temporal.Instant.fromEpochMilliseconds(+date).toZonedDateTimeISO(Temporal.Now.timeZoneId()).toPlainDate();
	}

	function headingFor(modified: Date, today: Temporal.PlainDate): string {
		const day = dayOf(modified);
		const age = day.until(today).days;
		if (age <= 0) return text('ai.mobile.today');
		if (age == 1) return text('ai.mobile.yesterday');
		if (age <= 7) return text('ai.mobile.past_week');
		return day.toLocaleString(undefined, { month: 'long', year: 'numeric' });
	}

	const entries = $derived.by(() => {
		const today = Temporal.Now.plainDateISO();
		const entries: Entry[] = [];
		let last: string | undefined;
		for (const conversation of shown) {
			const heading = headingFor(conversation.modified, today);
			if (heading != last) entries.push({ heading });
			last = heading;
			entries.push(conversation);
		}
		return entries;
	});

	function setup(list: ListView): void {
		const view = list.android as android.widget.ListView;
		// keeps the last conversations clear of the floating button
		view.setClipToPadding(false);
		view.setPadding(0, 0, 0, Utils.layout.toDevicePixels(96));
	}

	function openMenu(conversation: Conversation): void {
		void attempt(() => showMenu({ header: conversation.title || text('ai.untitled') }, ...conversationActions(conversation)));
	}
</script>

<gridLayout rows="auto, auto, *">
	<RunningTimers row="0" />
	{#if store.conversations.length > 10}
		<textField
			row="1"
			bind:text={search}
			hint={text('ai.mobile.search')}
			autocorrect={false}
			autocapitalizationType="none"
			margin="8 16 4 16"
		/>
	{/if}
	<pullToRefresh row="2" {refreshing} {onrefresh}>
		<listView
			items={entries}
			separatorColor="transparent"
			itemTemplateSelector={(entry: Entry) => ('heading' in entry ? 'heading' : 'conversation')}
			onloaded={event => setup(event.object as ListView)}
		>
			<Template key="heading">
				{#snippet children({ item })}
					<label class="heading" text={(item as { heading: string }).heading} />
				{/snippet}
			</Template>
			<Template key="conversation">
				{#snippet children({ item })}
					{const conversation = $derived(item as Conversation)}
					<label
						class="conversation"
						text={conversation.title || text('ai.untitled')}
						maxLines={1}
						ontap={() => openScreen({ kind: 'chat', id: conversation.id })}
						onlongPress={() => openMenu(conversation)}
					/>
				{/snippet}
			</Template>
		</listView>
	</pullToRefresh>

	{#if !store.ready}
		{#if error}
			<label row="2" class="error list-message" text={error} textWrap verticalAlignment="top" />
		{:else}
			<activityIndicator row="2" busy verticalAlignment="top" marginTop={32} />
		{/if}
	{:else if !shown.length}
		<label
			row="2"
			class="subtle list-message"
			text={text(query ? 'ai.mobile.no_results' : 'ai.mobile.no_chats')}
			textWrap
			verticalAlignment="top"
		/>
	{/if}
</gridLayout>

<style>
	.heading {
		margin: 16 20 4 20;
	}

	.conversation {
		padding: 14 20;
	}
</style>
